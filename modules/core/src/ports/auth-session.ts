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

export type AuthSessionEvent =
  | "INITIAL_SESSION"
  | "SIGNED_IN"
  | "SIGNED_OUT"
  | "TOKEN_REFRESHED"
  | "USER_UPDATED"
  | "PASSWORD_RECOVERY"
  | "MFA_CHALLENGE_VERIFIED";

export type AuthSessionProviderError =
  | { readonly code: "authentication.session_read_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.oauth_sign_in_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.sign_out_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.user_read_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.code_exchange_failed"; readonly retryable: boolean }
  | { readonly code: "authentication.claims_read_failed"; readonly retryable: boolean };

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
