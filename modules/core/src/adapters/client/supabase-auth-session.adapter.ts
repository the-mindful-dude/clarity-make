import { createClient } from "@repo/auth/client";
import { err, ok } from "../../index.js";
import type {
  AuthSession,
  AuthSessionEvent,
  AuthSessionProvider,
  AuthSessionProviderError,
  AuthSessionUser,
  OAuthProvider,
} from "../../ports/auth-session.js";

interface SupabaseUser {
  readonly id: string;
  readonly email?: string | null;
  readonly user_metadata?: Record<string, unknown>;
}

interface SupabaseSession {
  readonly access_token: string;
  readonly expires_at?: number;
  readonly user: SupabaseUser;
}

interface SupabaseBrowserAuthClient {
  readonly auth: {
    getSession(): Promise<{
      readonly data: { readonly session: SupabaseSession | null };
      readonly error: unknown | null;
    }>;
    signInWithOAuth(input: {
      readonly provider: OAuthProvider;
      readonly options: { readonly redirectTo: string };
    }): Promise<{ readonly error: unknown | null }>;
    signOut(): Promise<{ readonly error: unknown | null }>;
    onAuthStateChange(
      handler: (event: string, session: SupabaseSession | null) => void,
    ): {
      readonly data: {
        readonly subscription: { unsubscribe(): void };
      };
    };
  };
}

function isRetryable(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("status" in error)) return true;
  const status = (error as { status?: unknown }).status;
  return typeof status !== "number" || status === 0 || status >= 500;
}

function mapUser(user: SupabaseUser): AuthSessionUser {
  return {
    id: user.id,
    email: user.email ?? null,
    userMetadata: user.user_metadata ?? {},
  };
}

function mapSession(session: SupabaseSession | null): AuthSession | null {
  if (!session) return null;
  return {
    accessToken: session.access_token,
    expiresAt: session.expires_at ?? null,
    user: mapUser(session.user),
  };
}

function mapEvent(event: string): AuthSessionEvent {
  switch (event) {
    case "INITIAL_SESSION": return "session.initialized";
    case "SIGNED_IN": return "session.signed_in";
    case "SIGNED_OUT": return "session.signed_out";
    case "TOKEN_REFRESHED": return "session.refreshed";
    default: return "session.updated";
  }
}

/** Browser-only Supabase adapter. SDK types stay inside this file. */
export function createSupabaseAuthSessionProvider(
  client?: SupabaseBrowserAuthClient,
): AuthSessionProvider {
  let resolvedClient = client;
  const getClient = () =>
    resolvedClient ??= createClient() as unknown as SupabaseBrowserAuthClient;

  return {
    async getSession() {
      try {
        const { data, error } = await getClient().auth.getSession();
        if (error) {
          return err({
            code: "authentication.session_read_failed",
            retryable: isRetryable(error),
          } satisfies AuthSessionProviderError);
        }
        return ok(mapSession(data.session));
      } catch {
        return err({
          code: "authentication.session_read_failed",
          retryable: true,
        } satisfies AuthSessionProviderError);
      }
    },

    async signInWithOAuth(input) {
      try {
        const { error } = await getClient().auth.signInWithOAuth({
          provider: input.provider,
          options: { redirectTo: input.redirectTo },
        });
        if (error) {
          return err({
            code: "authentication.oauth_sign_in_failed",
            retryable: isRetryable(error),
          } satisfies AuthSessionProviderError);
        }
        return ok(undefined);
      } catch {
        return err({
          code: "authentication.oauth_sign_in_failed",
          retryable: true,
        } satisfies AuthSessionProviderError);
      }
    },

    async signOut() {
      try {
        const { error } = await getClient().auth.signOut();
        if (error) {
          return err({
            code: "authentication.sign_out_failed",
            retryable: isRetryable(error),
          } satisfies AuthSessionProviderError);
        }
        return ok(undefined);
      } catch {
        return err({
          code: "authentication.sign_out_failed",
          retryable: true,
        } satisfies AuthSessionProviderError);
      }
    },

    subscribe(handler) {
      const { data } = getClient().auth.onAuthStateChange((event, session) => {
        handler(mapEvent(event), mapSession(session));
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
