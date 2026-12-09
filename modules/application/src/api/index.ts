import type { Result } from "@repo/core";
import type {
  AccessTokenAuthenticator,
  AuthenticationError,
  AuthenticatedPrincipal,
} from "@repo/core/server";

import type { RealtimeTransport } from "@repo/core";
import { workflowBroadcast, workflowRuntimeBroadcast } from "../server/realtime.js";
export type { RealtimeTransport } from "@repo/core";
export { workflowBroadcast } from "../server/realtime.js";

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

export interface ApiApplication {
  readonly workflows: {
    listByUser(userId: string): Promise<readonly ApiWorkflowSummary[]>;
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
}

/** Creates the server-side application facade from provider-neutral ports. */
export function createApiApplication(options: ApiApplicationOptions): ApiApplication {
  return {
    workflows: {
      listByUser: (userId) => options.workflowReader.listByUser(userId),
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
