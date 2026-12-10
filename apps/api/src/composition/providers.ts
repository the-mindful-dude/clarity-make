import { createApiApplication } from "@repo/application/api";
import {
  createWorkflow, createWorkflowFromTemplate, getWorkflowsByUser,
  duplicateWorkflow, deleteWorkflow, updateWorkflowMetadata,
  createWorkspace, updateWorkspace, deleteWorkspace, moveWorkflowToWorkspace, getWorkspacesByUser,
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
});
