import { definePort } from "../index.js";
import type { Result } from "../index.js";
import type {
  AuthSessionProviderError,
  AuthSessionUser,
  OAuthProvider,
} from "./auth-session.js";

export interface AuthCookie {
  readonly name: string;
  readonly value: string;
  readonly options?: Readonly<Record<string, unknown>>;
}

export interface AuthCookieStore {
  getAll(): readonly AuthCookie[];
  setAll(cookies: readonly AuthCookie[]): void;
}

export interface AuthServerSessionProvider {
  getUser(): Promise<Result<AuthSessionUser | null, AuthSessionProviderError>>;
  exchangeCodeForSession(code: string): Promise<Result<void, AuthSessionProviderError>>;
  signInWithOAuth(input: {
    readonly provider: OAuthProvider;
    readonly redirectTo: string;
  }): Promise<Result<string | null, AuthSessionProviderError>>;
  refreshSession(): Promise<Result<void, AuthSessionProviderError>>;
  signOut(): Promise<Result<void, AuthSessionProviderError>>;
}

export const authServerSessionProviderPort = definePort<AuthServerSessionProvider>(
  "core.authentication.server-session-provider",
);
