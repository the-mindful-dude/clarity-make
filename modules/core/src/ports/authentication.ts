import type { ActorContext, RequestContext } from "../contracts/context.js";
import type { Result } from "../contracts/result.js";

export interface AuthenticationAdapterInput {
  readonly credentials: Readonly<Record<string, unknown>>;
  readonly context: RequestContext;
}

export interface AuthenticationAdapterPort {
  authenticate(input: AuthenticationAdapterInput): Promise<Result<ActorContext>>;
}
