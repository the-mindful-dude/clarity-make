import { createSupabaseServerClient } from "@repo/auth/server";
import { err, ok } from "../../index.js";
import type {
  AuthCookieStore,
  AuthServerSessionProvider,
} from "../../ports/auth-server-session.js";
import type {
  AuthSessionProviderError,
  AuthSessionUser,
  OAuthProvider,
} from "../../ports/auth-session.js";

interface SupabaseUser {
  readonly id: string;
  readonly email?: string | null;
  readonly user_metadata?: Record<string, unknown>;
}

interface SupabaseServerAuthClient {
  readonly auth: {
    getUser(): Promise<{
      readonly data: { readonly user: SupabaseUser | null };
      readonly error: unknown | null;
    }>;
    exchangeCodeForSession(code: string): Promise<{ readonly error: unknown | null }>;
    signInWithOAuth(input: {
      readonly provider: OAuthProvider;
      readonly options: { readonly redirectTo: string };
    }): Promise<{
      readonly data: { readonly url: string | null };
      readonly error: unknown | null;
    }>;
    getClaims(): Promise<{ readonly error: unknown | null }>;
    signOut(): Promise<{ readonly error: unknown | null }>;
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

function failure(
  code: AuthSessionProviderError["code"],
  error: unknown,
): AuthSessionProviderError {
  return { code, retryable: isRetryable(error) };
}

export async function createSupabaseServerAuthProvider(
  cookieStore: AuthCookieStore,
): Promise<AuthServerSessionProvider> {
  const client = (await createSupabaseServerClient(async () => ({
    getAll: () => cookieStore.getAll(),
    set: (name: string, value: string, options: unknown) =>
      cookieStore.setAll([{ name, value, options: options as Record<string, unknown> }]),
  }))) as unknown as SupabaseServerAuthClient;

  return {
    async getUser() {
      try {
        const { data, error } = await client.auth.getUser();
        if (error) return err(failure("authentication.user_read_failed", error));
        return ok(data.user ? mapUser(data.user) : null);
      } catch (error) {
        return err(failure("authentication.user_read_failed", error));
      }
    },
    async exchangeCodeForSession(code) {
      try {
        const { error } = await client.auth.exchangeCodeForSession(code);
        return error
          ? err(failure("authentication.code_exchange_failed", error))
          : ok(undefined);
      } catch (error) {
        return err(failure("authentication.code_exchange_failed", error));
      }
    },
    async signInWithOAuth(input) {
      try {
        const { data, error } = await client.auth.signInWithOAuth({
          provider: input.provider,
          options: { redirectTo: input.redirectTo },
        });
        return error
          ? err(failure("authentication.oauth_sign_in_failed", error))
          : ok(data.url);
      } catch (error) {
        return err(failure("authentication.oauth_sign_in_failed", error));
      }
    },
    async refreshSession() {
      try {
        const { error } = await client.auth.getClaims();
        return error
          ? err(failure("authentication.session_refresh_failed", error))
          : ok(undefined);
      } catch (error) {
        return err(failure("authentication.session_refresh_failed", error));
      }
    },
    async signOut() {
      try {
        const { error } = await client.auth.signOut();
        return error
          ? err(failure("authentication.sign_out_failed", error))
          : ok(undefined);
      } catch (error) {
        return err(failure("authentication.sign_out_failed", error));
      }
    },
  };
}
