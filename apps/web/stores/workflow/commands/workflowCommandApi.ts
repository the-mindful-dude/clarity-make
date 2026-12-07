import { db } from '../../../lib/db/workflow.db';
import {
  webApplication,
  getWebApplicationErrorMessage,
  getAuthenticationErrorMessage,
  type WebApplicationError,
} from '../../../lib/application';
import { createWorkflowDraftAdapter } from '../adapters/workflowDraft';
import { graphStore } from '../graphStore';
import { runtimeStore } from '../runtimeStore';
import { sessionStore } from '../sessionStore';
import {
  createWorkflowCommands,
  type ClientResult,
  type ExecutionClientPort,
  type WorkflowClientPort,
} from './workflowCommands';
import { reportError } from './workflowErrorReporting';

type FacadeResult<T> =
  | { readonly ok: true; readonly value: T | null }
  | { readonly ok: false; readonly error: WebApplicationError };

function toClientResult<T>(result: FacadeResult<T>): ClientResult {
  if (result.ok === false) {
    return [null, new Error(getWebApplicationErrorMessage(result.error))];
  }
  return [result.value, null];
}

/**
 * Commands are stateless orchestration. Network operations are adapted from
 * the application facade, while the injectable command factory remains the
 * unit-test seam.
 */
async function defaultGetAccessToken(): Promise<string> {
  const result = await webApplication.auth.getAccessToken();
  if (result.ok === false) {
    throw new Error(getAuthenticationErrorMessage(result.error));
  }
  if (!result.value) throw new Error('No active session found');
  return result.value;
}

const workflowClient: WorkflowClientPort = {
  getGraph: async (workflowId, token) =>
    toClientResult(await webApplication.workflows.getGraph(workflowId, token)),
  saveGraph: async (workflowId, token, payload) =>
    toClientResult(await webApplication.workflows.saveGraph(workflowId, payload, token)),
  run: async (runId, token) =>
    toClientResult(await webApplication.workflows.run(runId, token)),
  deploy: async (workflowId, data, token) =>
    toClientResult(await webApplication.workflows.deploy(
      workflowId,
      data as Record<string, unknown>,
      token,
    )),
  getAllDeployment: async (workflowId, token) =>
    toClientResult(await webApplication.workflows.getAllDeployments(workflowId, token)),
  deleteDeployment: async (workflowId, token) =>
    toClientResult(await webApplication.workflows.deleteDeployment(workflowId, token)),
};

const executionsClient: ExecutionClientPort = {
  getLogs: async (executionId, token) =>
    toClientResult(await webApplication.executions.getLogs(executionId, token)),
};

export const workflowCommands = createWorkflowCommands({
  graph: graphStore,
  runtime: runtimeStore,
  session: sessionStore,
  workflowClient,
  executionsClient,
  getAccessToken: defaultGetAccessToken,
  draft: createWorkflowDraftAdapter(db.drafts),
  onError: reportError,
});

export const loadGraph = workflowCommands.loadGraph;
export const saveGraph = workflowCommands.saveGraph;
export const runWorkflow = workflowCommands.runWorkflow;
export const deployWorkflow = workflowCommands.deployWorkflow;
export const deleteDeployment = workflowCommands.deleteDeployment;
export const getExecutionLogs = workflowCommands.getExecutionLogs;
