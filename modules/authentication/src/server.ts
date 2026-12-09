import type { AuthServerSessionProvider } from "@repo/core/server";

export type ServerAuthenticationService = AuthServerSessionProvider;

/** Exposes request-scoped server authentication use cases without SDK types. */
export function createServerAuthenticationService(
  provider: AuthServerSessionProvider,
): ServerAuthenticationService {
  return {
    getUser: () => provider.getUser(),
    exchangeCodeForSession: (code) => provider.exchangeCodeForSession(code),
    signInWithOAuth: (input) => provider.signInWithOAuth(input),
    refreshSession: () => provider.refreshSession(),
    signOut: () => provider.signOut(),
  };
}

export {
  createAuthorizationContextResolver,
} from "./application/authorization-context.js";
export type {
  AuthorizationContextResolutionError,
  AuthorizationContextResolver,
  AuthorizationMembershipReadError,
  TrustedAuthorizationMembershipReader,
} from "./application/authorization-context.js";
