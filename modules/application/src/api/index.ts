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

export interface ApiApplication {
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
}

/** Creates the server-side application facade from provider-neutral ports. */
export function createApiApplication(options: ApiApplicationOptions): ApiApplication {
  return {
    realtime: {
      workflow: (workflowId) => workflowBroadcast(options.realtimeTransport, workflowId),
      workflowRuntime: (workflowId) => workflowRuntimeBroadcast(options.realtimeTransport, workflowId),
    },
    authentication: {
      authenticateAccessToken: (accessToken) => options.authenticator.authenticate(accessToken),
    },
  };
}
