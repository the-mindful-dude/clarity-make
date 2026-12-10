import { createApiApplication } from "@repo/application/api";
import {
  createWorkflow, createWorkflowFromTemplate, getWorkflowsByUser,
  createWorkspace, updateWorkspace, deleteWorkspace, moveWorkflowToWorkspace,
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
  workspaceCommands: {
    create: createWorkspace,
    update: updateWorkspace,
    delete: async ({ id, userId }) => { await deleteWorkspace(id, userId); },
  },
  workflowWorkspaceMover: { moveToWorkspace: moveWorkflowToWorkspace },
});
