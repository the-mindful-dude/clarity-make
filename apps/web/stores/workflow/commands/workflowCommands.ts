import type { GlobalVariable, WorkflowEdge, WorkflowNode } from '@neuron/shared';
import {
  mapDeploymentRows,
  mapExecutionLogRows,
  mapGraphResponse,
  type DeploymentRow,
  type GraphResponseRow,
} from '../../../lib/graphMappers';
import { SAVED_STATUS_RESET_MS } from '../constants';
import { graphStore } from '../graphStore';
import { runtimeStore } from '../runtimeStore';
import { sessionStore } from '../sessionStore';
import type { WorkflowDeploymentRecord, WorkflowExecutionLog } from '../types';
import type { WorkflowDraftAdapter } from '../adapters/workflowDraft';
import { runWithRetry } from './workflowSync';

/**
 * Orchestration boundary for cloud load / save / run / deploy / logs.
 * Network clients, token access and persistence are injected; this module only
 * coordinates store writes and session flags. Store access uses the vanilla
 * `getState()` API because commands never run during React render.
 */

export type ClientResult = [unknown, unknown];

export interface WorkflowClientPort {
  getGraph(workflowId: string, token: string): Promise<ClientResult>;
  saveGraph(
    workflowId: string,
    token: string,
    payload: {
      graph: { nodes: WorkflowNode[]; edges: WorkflowEdge[] };
      globalVariables: GlobalVariable[];
    }
  ): Promise<ClientResult>;
  run(runId: string, token: string): Promise<ClientResult>;
  deploy(workflowId: string, data: unknown, token: string): Promise<ClientResult>;
  getAllDeployment(workflowId: string, token: string): Promise<ClientResult>;
  deleteDeployment(workflowId: string, token: string): Promise<ClientResult>;
}

export interface ExecutionClientPort {
  getLogs(executionId: string, token: string): Promise<ClientResult>;
}

export interface WorkflowCommandDeps {
  graph: typeof graphStore;
  runtime: typeof runtimeStore;
  session: typeof sessionStore;
  workflowClient: WorkflowClientPort;
  executionsClient: ExecutionClientPort;
  getAccessToken: () => Promise<string>;
  draft: WorkflowDraftAdapter;
  onError?: (error: unknown, context: string) => void;
}

export function createWorkflowCommands(deps: WorkflowCommandDeps) {
  const isBrowserOffline = (): boolean =>
    typeof navigator !== 'undefined' && navigator.onLine === false;
  const isConnectionUnavailable = (): boolean =>
    isBrowserOffline() || !deps.session.getState().isOnline;

  const restoreLocalDraft = (
    workflowId: string,
    draft: Awaited<ReturnType<WorkflowDraftAdapter['get']>>
  ): void => {
    if (!draft) return;
    const graph = deps.graph.getState();
    graph.setWorkflowId(workflowId);
    graph.setGraph(draft.graph);
    graph.updateGlobalVars(draft.globalVariables);
    graph.markClean();
    deps.runtime.getState().clearRuntime();
  };

  const reportError = (error: unknown, context: string): void => {
    deps.session.getState().setError(
      error instanceof Error ? error.message : String(error)
    );
    deps.onError?.(error, context);
  };

  const loadDeployment = async (workflowId: string): Promise<void> => {
    try {
      const token = await deps.getAccessToken();
      const [data, error] = await deps.workflowClient.getAllDeployment(
        workflowId,
        token
      );
      if (error) throw error;
      deps.graph.getState().setDeployment(
        mapDeploymentRows(data as DeploymentRow[] | null | undefined)
      );
    } catch (error) {
      reportError(error, 'loadDeployment');
    }
  };

  return {
    async loadGraph(workflowId: string): Promise<void> {
      deps.session.getState().beginBootstrap();
      deps.graph.getState().setWorkflowId(workflowId);

      let localDraft: Awaited<ReturnType<WorkflowDraftAdapter['get']>>;
      try {
        localDraft = await deps.draft.get(workflowId);
        deps.session.getState().setLocalPersistenceAvailable(Boolean(localDraft));
      } catch (draftError) {
        localDraft = undefined;
        deps.session.getState().setLocalPersistenceAvailable(false);
        if (isConnectionUnavailable()) {
          const message =
            'The local workflow copy could not be read. Reconnect to load this workflow.';
          deps.session.getState().failBootstrap(message);
          reportError(draftError, 'loadGraph');
          return;
        }
      }

      // A pending local revision is newer user work; never replace it with
      // the last server snapshot during bootstrap.
      if (localDraft && (isConnectionUnavailable() || !localDraft.synced)) {
        restoreLocalDraft(workflowId, localDraft);
        deps.session.getState().completeBootstrap();
        return;
      }

      if (isConnectionUnavailable()) {
        deps.session.getState().failBootstrap(
          'This workflow has not been loaded in this browser yet. Reconnect and open it once before editing offline.'
        );
        return;
      }

      try {
        const token = await deps.getAccessToken();
        const [data, error] = await deps.workflowClient.getGraph(workflowId, token);
        if (error) throw error;

        const mapped = mapGraphResponse(data as GraphResponseRow);
        const graph = deps.graph.getState();
        graph.setGraph(mapped.graph);
        graph.updateGlobalVars(mapped.globalVariables);
        deps.runtime.getState().setExecutions(mapped.executions);
        await loadDeployment(workflowId);

        // Cache a known-good server snapshot before declaring offline editing
        // safe. If IndexedDB is unavailable/quota-limited, online editing still
        // works, but the offline continuation action stays disabled.
        try {
          const persistedRevision = await deps.draft.put(
            workflowId,
            mapped.graph,
            mapped.globalVariables
          );
          deps.session.getState().setLocalPersistenceAvailable(true);
          // If another tab wrote while bootstrap was caching this response,
          // compare-and-mark refuses to mark that newer revision as synced.
          await deps.draft.markSynced(workflowId, persistedRevision);
        } catch (persistenceError) {
          deps.session.getState().setLocalPersistenceAvailable(false);
          console.error(
            'Unable to cache a local workflow snapshot for offline editing.',
            persistenceError
          );
        }

        deps.graph.getState().markClean();
        deps.session.getState().setError(null);
        deps.session.getState().completeBootstrap();
      } catch (error) {
        if (localDraft) {
          restoreLocalDraft(workflowId, localDraft);
          deps.session.getState().completeBootstrap();
          reportError(error, 'loadGraph');
          return;
        }
        deps.session.getState().failBootstrap(
          error instanceof Error ? error.message : String(error)
        );
        reportError(error, 'loadGraph');
      }
    },

    async saveGraph(workflowId: string): Promise<boolean> {
      if (isConnectionUnavailable()) {
        deps.session.getState().setSaving(false);
        deps.session.getState().setSaveStatus('idle');
        return false;
      }

      const result = await runWithRetry(async (attempt) => {
        if (isConnectionUnavailable()) {
          throw new Error('The browser is offline; the workflow remains queued locally.');
        }
        const session = deps.session.getState();
        session.setRetryCount(attempt);
        session.setSaveStatus(attempt > 0 ? 'retrying' : 'saving');
        session.setSaving(true);

        const token = await deps.getAccessToken();
        const currentGraph = deps.graph.getState();
        const draft = await deps.draft.get(workflowId);
        const useCurrentGraph = currentGraph.isDirty || !draft;
        if (!draft && !currentGraph.isDirty) {
          deps.session.getState().setSaveStatus('idle');
          return 'no-draft';
        }

        // The in-memory graph is authoritative while dirty. This recovers
        // edits if IndexedDB temporarily rejected a local write.
        const graphSnapshot = useCurrentGraph ? currentGraph.graph : draft!.graph;
        const globalVariablesSnapshot = useCurrentGraph
          ? currentGraph.globalVariables
          : draft!.globalVariables;

        const [, error] = await deps.workflowClient.saveGraph(workflowId, token, {
          graph: {
            nodes: Object.values(graphSnapshot.nodes),
            edges: Object.values(graphSnapshot.edges),
          },
          globalVariables: Object.values(globalVariablesSnapshot),
        });
        if (error) throw error;

        if (useCurrentGraph) {
          const currentAfterUpload = deps.graph.getState();
          if (
            currentAfterUpload.graph !== graphSnapshot ||
            currentAfterUpload.globalVariables !== globalVariablesSnapshot
          ) {
            throw new Error(
              'The workflow changed during sync; retrying with the latest in-memory revision.'
            );
          }

          // Refresh the local recovery point after uploading the in-memory
          // revision. The server copy is still safe when IndexedDB is down,
          // but offline continuation remains disabled.
          let persistedRevision: number | null = null;
          try {
            persistedRevision = await deps.draft.put(
              workflowId,
              graphSnapshot,
              globalVariablesSnapshot
            );
            deps.session.getState().setLocalPersistenceAvailable(true);
          } catch (persistenceError) {
            deps.session.getState().setLocalPersistenceAvailable(false);
            console.error(
              'The server received the workflow, but the local recovery copy could not be updated.',
              persistenceError
            );
          }

          if (persistedRevision !== null) {
            const markedSynced = await deps.draft.markSynced(
              workflowId,
              persistedRevision
            );
            if (!markedSynced) {
              // Another edit won the local revision race. Keep it unsynced and
              // retry instead of claiming the newer graph reached the server.
              throw new Error(
                'A newer local graph revision was written during sync; retrying.'
              );
            }
          }
        } else {
          const markedSynced = await deps.draft.markSynced(
            workflowId,
            draft!.updatedAt
          );
          if (!markedSynced) {
            throw new Error(
              'The workflow changed during sync; retrying with the latest local revision.'
            );
          }
        }

        const latestGraph = deps.graph.getState();
        if (
          latestGraph.graph !== currentGraph.graph ||
          latestGraph.globalVariables !== currentGraph.globalVariables
        ) {
          throw new Error(
            'The workflow changed during sync; retrying with the latest revision.'
          );
        }
        latestGraph.markClean();
        deps.session.getState().setSaveStatus('saved');
        deps.session.getState().setRetryCount(0);
        setTimeout(() => {
          deps.session.getState().setSaveStatus('idle');
        }, SAVED_STATUS_RESET_MS);
        return 'saved';
      }, {
        shouldRetry: () => !isConnectionUnavailable(),
      });

      deps.session.getState().setSaving(false);
      if (!result.ok) {
        deps.session.getState().setSaveStatus('error');
        reportError(result.error, 'saveGraph');
      }
      return result.ok;
    },

    async runWorkflow(workflowId: string): Promise<boolean> {
      if (isConnectionUnavailable()) return false;
      deps.runtime.getState().resetNodeStatus();
      deps.session.getState().setRunning(true);
      try {
        const token = await deps.getAccessToken();
        const [, error] = await deps.workflowClient.run(workflowId, token);
        if (error) throw error;
        return true;
      } catch (error) {
        reportError(error, 'runWorkflow');
        return false;
      } finally {
        deps.session.getState().setRunning(false);
      }
    },

    async deployWorkflow(
      workflowId: string,
      data: { private: boolean; secretKey: string }
    ): Promise<boolean> {
      if (isConnectionUnavailable()) return false;
      const state = deps.graph.getState();
      const nodes = Object.values(state.graph.nodes);
      if (nodes.length === 0) return false;

      deps.session.getState().setDeploying(true);
      try {
        const token = await deps.getAccessToken();
        const [deployed, error] = await deps.workflowClient.deploy(
          workflowId,
          {
            ...data,
            name: state.workflow.name || 'Untitled',
            nodes,
            edges: Object.values(state.graph.edges),
          },
          token
        );
        if (error) throw error;
        if (deployed && typeof deployed === 'object' && 'id' in deployed) {
          deps.graph
            .getState()
            .updateDeployment(deployed as WorkflowDeploymentRecord);
        }
        return true;
      } catch (error) {
        reportError(error, 'deployWorkflow');
        return false;
      } finally {
        deps.session.getState().setDeploying(false);
      }
    },

    async deleteDeployment(workflowId: string): Promise<boolean> {
      if (isConnectionUnavailable()) return false;
      try {
        const token = await deps.getAccessToken();
        const [, error] = await deps.workflowClient.deleteDeployment(
          workflowId,
          token
        );
        if (error) throw error;
        deps.graph.getState().setDeployment(null);
        return true;
      } catch (error) {
        reportError(error, 'deleteDeployment');
        return false;
      }
    },

    async getExecutionLogs(
      executionId: string
    ): Promise<Record<string, WorkflowExecutionLog>> {
      deps.session.getState().setLogsLoading(true);
      try {
        const token = await deps.getAccessToken();
        const [data, error] = await deps.executionsClient.getLogs(
          executionId,
          token
        );
        if (error) throw error;
        const logs = mapExecutionLogRows(data as WorkflowExecutionLog[] | undefined);
        deps.runtime.getState().setLogs(logs);
        return logs;
      } catch (error) {
        reportError(error, 'getExecutionLogs');
        return {};
      } finally {
        deps.session.getState().setLogsLoading(false);
      }
    },
  };
}
