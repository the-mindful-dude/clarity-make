import { err, ok } from "@repo/core";
import type {
  AuthSession,
  AuthSessionEvent,
  AuthSessionProvider,
  AuthSessionProviderError,
  OAuthProvider,
  Result,
} from "@repo/core";

export interface AuthenticationService {
  getSession(): Promise<Result<AuthSession | null, AuthSessionProviderError>>;
  getAccessToken(): Promise<Result<string | null, AuthSessionProviderError>>;
  signInWithOAuth(input: {
    readonly provider: OAuthProvider;
    readonly redirectTo: string;
  }): Promise<Result<void, AuthSessionProviderError>>;
  signOut(): Promise<Result<void, AuthSessionProviderError>>;
  subscribe(
    handler: (event: AuthSessionEvent, session: AuthSession | null) => void,
  ): () => void;
}

export function createAuthenticationService(
  provider: AuthSessionProvider,
): AuthenticationService {
  return {
    getSession: () => provider.getSession(),

    async getAccessToken() {
      const session = await provider.getSession();
      if (session.ok === false) return err(session.error);
      return ok(session.value?.accessToken ?? null);
    },

    signInWithOAuth: (input) => provider.signInWithOAuth(input),
    signOut: () => provider.signOut(),
    subscribe: (handler) => provider.subscribe(handler),
  };
}
