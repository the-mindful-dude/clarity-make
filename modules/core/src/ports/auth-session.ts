import type { Result } from "../index.js";
import { definePort } from "../index.js";

export type OAuthProvider = "google" | "github";

export interface AuthSessionUser {
  readonly id: string;
  readonly email: string | null;
  readonly userMetadata: Readonly<Record<string, unknown>>;
}

export interface AuthSession {
  readonly accessToken: string;
  readonly expiresAt: number | null;
  readonly user: AuthSessionUser;
}

/** Provider-neutral session lifecycle events. */
export type AuthSessionEvent =
  | "session.initialized"
  | "session.signed_in"
  | "session.signed_out"
  | "session.refreshed"
  | "session.updated";

export type AuthSessionProviderError =
  | { readonly code: "authentication.session_read_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.oauth_sign_in_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.sign_out_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.user_read_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.code_exchange_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.session_refresh_failed"; readonly retryable: boolean };

export interface AuthSessionProvider {
  getSession(): Promise<Result<AuthSession | null, AuthSessionProviderError>>;
  signInWithOAuth(input: {
    readonly provider: OAuthProvider;
    readonly redirectTo: string;
  }): Promise<Result<void, AuthSessionProviderError>>;
  signOut(): Promise<Result<void, AuthSessionProviderError>>;
  subscribe(
    handler: (event: AuthSessionEvent, session: AuthSession | null) => void,
  ): () => void;
}

export const authSessionProviderPort = definePort<AuthSessionProvider>(
  "core.authentication.session-provider",
);
