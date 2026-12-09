import type { Result } from "@repo/core";
import type {
  AccessTokenAuthenticator,
  AuthenticationError,
  AuthenticatedPrincipal,
} from "@repo/core/server";

export type { RealtimeTransport } from "@repo/core";
export { workflowBroadcast, workflowRuntimeBroadcast } from "../server/realtime.js";

export interface ApiApplication {
  readonly authentication: {
    authenticateAccessToken(
      accessToken: string,
    ): Promise<Result<AuthenticatedPrincipal, AuthenticationError>>;
  };
}

export interface ApiApplicationOptions {
  readonly authenticator: AccessTokenAuthenticator;
}

/** Creates the server-side application facade from provider-neutral ports. */
export function createApiApplication(options: ApiApplicationOptions): ApiApplication {
  return {
    authentication: {
      authenticateAccessToken: (accessToken) => options.authenticator.authenticate(accessToken),
    },
  };
}
