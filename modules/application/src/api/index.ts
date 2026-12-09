import type { Result } from "@repo/core";
import type {
  AccessTokenAuthenticator,
  AuthenticationError,
  AuthenticatedPrincipal,
} from "@repo/core/server";

import type { RealtimeTransport } from "@repo/core";
import { workflowBroadcast, workflowRuntimeBroadcast } from "../server/realtime.js";
export type { RealtimeTransport } from "@repo/core";

export interface WorkflowRealtimePublisher {
  dispatch(type: string, payload: object): Promise<void>;
}

export interface ApiWorkflowSummary {
  readonly id: string;
  readonly userId: string;
  readonly workspaceId: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly runs: number | null;
  readonly isActive: boolean;
  readonly status: "draft" | "active" | "archived";
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface WorkflowListReader {
  listByUser(userId: string): Promise<readonly ApiWorkflowSummary[]>;
}

export interface CreateWorkflowInput {
  readonly userId: string;
  readonly name: string;
  readonly description?: string;
  readonly workspaceId?: string;
}

export interface CreateWorkflowFromTemplateInput extends CreateWorkflowInput {
  readonly templateId: string;
}

export interface WorkflowCreator {
  create(input: CreateWorkflowInput): Promise<ApiWorkflowSummary>;
  createFromTemplate(input: CreateWorkflowFromTemplateInput): Promise<ApiWorkflowSummary>;
}

export interface ApiApplication {
  readonly workflows: {
    listByUser(userId: string): Promise<readonly ApiWorkflowSummary[]>;
    create(input: CreateWorkflowInput): Promise<ApiWorkflowSummary>;
    createFromTemplate(input: CreateWorkflowFromTemplateInput): Promise<ApiWorkflowSummary>;
  };
  readonly realtime: {
    workflow(workflowId: string): WorkflowRealtimePublisher;
    workflowRuntime(workflowId: string): WorkflowRealtimePublisher;
  };
  readonly authentication: {
    authenticateAccessToken(
      accessToken: string,
    ): Promise<Result<AuthenticatedPrincipal, AuthenticationError>>;
  };
}

export interface ApiApplicationOptions {
  readonly authenticator: AccessTokenAuthenticator;
  readonly realtimeTransport: RealtimeTransport;
  readonly workflowReader: WorkflowListReader;
  readonly workflowCreator: WorkflowCreator;
}

/** Creates the server-side application facade from provider-neutral ports. */
export function createApiApplication(options: ApiApplicationOptions): ApiApplication {
  return {
    workflows: {
      listByUser: (userId) => options.workflowReader.listByUser(userId),
      create: (input) => options.workflowCreator.create(input),
      createFromTemplate: (input) => options.workflowCreator.createFromTemplate(input),
    },
    realtime: {
      workflow: (workflowId) => workflowBroadcast(options.realtimeTransport, workflowId),
      workflowRuntime: (workflowId) => workflowRuntimeBroadcast(options.realtimeTransport, workflowId),
    },
    authentication: {
      authenticateAccessToken: (accessToken) => options.authenticator.authenticate(accessToken),
    },
  };
}
