import { createPortToken } from "@repo/core/client";
import type { ActorContext, RequestContext, Result } from "@repo/core/client";

export interface AuthenticationInput {
  readonly credentials: Readonly<Record<string, unknown>>;
  readonly context: RequestContext;
}

export interface AuthenticationPort {
  authenticate(input: AuthenticationInput): Promise<Result<ActorContext>>;
}

export const authenticationPort = createPortToken<AuthenticationPort>("authentication.service");
