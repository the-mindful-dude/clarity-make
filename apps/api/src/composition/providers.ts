import { createApiApplication } from "@repo/application/api";
import {
  createWorkflow, createWorkflowFromTemplate, getWorkflowsByUser,
  duplicateWorkflow, deleteWorkflow, updateWorkflowMetadata, addNodeToWorkflow, getExecutionsByWorkflow,
  createWorkspace, updateWorkspace, deleteWorkspace, moveWorkflowToWorkspace, getWorkspacesByUser,
  getWorkflowGraph, getGlobalVariables, saveWorkflowGraph, saveGlobalVariables,
} from "@repo/db";
import {
  createSupabaseAccessTokenAuthenticator,
  createSupabaseRealtimeTransportAdapter,
} from "@repo/core/server";

/** API host composition root: provider selection stays isolated in this file. */
export const realtimeTransport = createSupabaseRealtimeTransportAdapter();

export const apiApplication = createApiApplication({
  authenticator: createSupabaseAccessTokenAuthenticator(),
  realtimeTransport,
  workflowReader: { listByUser: getWorkflowsByUser },
  workflowCreator: { create: createWorkflow, createFromTemplate: createWorkflowFromTemplate },
  workflowExecutionReader: { listByWorkflow: ({ workflowId, userId }) => getExecutionsByWorkflow(userId, workflowId) },
  workflowManagement: {
    duplicate: duplicateWorkflow,
    delete: async ({ workflowId, userId }) => { await deleteWorkflow(workflowId, userId); },
    updateMetadata: updateWorkflowMetadata,
  },
  workspaceReader: { listByUser: getWorkspacesByUser },
  workspaceCommands: {
    create: createWorkspace,
    update: updateWorkspace,
    delete: async ({ id, userId }) => { await deleteWorkspace(id, userId); },
  },
  workflowWorkspaceMover: { moveToWorkspace: moveWorkflowToWorkspace },
  workflowNodeAppender: {
    addNode: async (input) => addNodeToWorkflow({
      workflowId: input.workflowId,
      userId: input.userId,
      node: input.node as Parameters<typeof addNodeToWorkflow>[0]["node"],
    }),
  },
  workflowGraphReader: {
    getGraph: getWorkflowGraph,
    getGraphState: async (input) => {
      const [graph, globalVariables] = await Promise.all([
        getWorkflowGraph(input),
        getGlobalVariables(input.workflowId),
      ]);
      return { graph, globalVariables: globalVariables ?? [] };
    },
  },
  workflowGraphWriter: {
    save: async (input) => {
      const result = await saveWorkflowGraph({
        workflowId: input.workflowId,
        userId: input.userId,
        nodesData: [...input.nodes] as Parameters<typeof saveWorkflowGraph>[0]["nodesData"],
        edgesData: [...input.edges] as Parameters<typeof saveWorkflowGraph>[0]["edgesData"],
      });
      const variables = await saveGlobalVariables(
        input.workflowId,
        [...input.globalVariables] as Parameters<typeof saveGlobalVariables>[1],
      );
      return { result, variables };
    },
  },
});
