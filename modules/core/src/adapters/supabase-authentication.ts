import { createSupabaseApiClient } from "@neuron/auth/server";
import { failure, success } from "../contracts/result.js";
import type {
  AuthenticationAdapterInput,
  AuthenticationAdapterPort
} from "../ports/authentication.js";

export interface SupabaseVerifiedUser {
  readonly id: string;
  readonly email?: string | null;
  readonly email_confirmed_at?: string | null;
}

export interface SupabaseTokenVerification {
  readonly user: SupabaseVerifiedUser | null;
  readonly error: unknown | null;
}

export interface SupabaseTokenVerifier {
  verify(accessToken: string): Promise<SupabaseTokenVerification>;
}

function createDefaultSupabaseTokenVerifier(): SupabaseTokenVerifier {
  const client = createSupabaseApiClient();
  return {
    async verify(accessToken) {
      const { data, error } = await client.auth.getUser(accessToken);
      return { user: data.user, error };
    }
  };
}

/**
 * Verifies a bearer access token with Supabase and maps the verified subject
 * and provider-confirmed email claims into the provider-neutral actor context.
 * Client construction is deferred until this adapter is created.
 */
export function createSupabaseAuthenticationAdapter(
  verifier: SupabaseTokenVerifier = createDefaultSupabaseTokenVerifier()
): AuthenticationAdapterPort {
  return {
    async authenticate(input: AuthenticationAdapterInput) {
      const candidate = input.credentials.accessToken;
      if (typeof candidate !== "string" || candidate.trim().length === 0) {
        return failure({
          code: "AUTH_CREDENTIALS_MISSING",
          message: "A valid access token is required.",
          retryable: false
        });
      }

      try {
        const verification = await verifier.verify(candidate.trim());
        if (verification.error !== null || !verification.user?.id) {
          return failure({
            code: "AUTH_INVALID_CREDENTIALS",
            message: "The supplied authentication credentials are invalid.",
            retryable: false
          });
        }

        const email = typeof verification.user.email === "string"
          ? verification.user.email
          : undefined;
        const emailVerified = Boolean(email && verification.user.email_confirmed_at);

        return success({
          actorId: verification.user.id,
          correlationId: input.context.correlationId,
          ...(email ? { email } : {}),
          emailVerified
        });
      } catch {
        return failure({
          code: "AUTH_PROVIDER_UNAVAILABLE",
          message: "Authentication could not be completed. Retry the request.",
          retryable: true
        });
      }
    }
  };
}
