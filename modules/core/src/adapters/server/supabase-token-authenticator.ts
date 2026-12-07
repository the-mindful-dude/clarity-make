import { err, ok } from "../../index.js";
import type {
  AccessTokenAuthenticator,
  AuthenticationError,
  AuthenticatedPrincipal,
} from "../../ports/authentication.js";

interface SupabaseUser {
  readonly id: string;
}

interface SupabaseAuthError {
  readonly status?: number | undefined;
}

export interface SupabaseTokenVerificationClient {
  readonly auth: {
    getUser(
      jwt: string,
    ): Promise<{
      readonly data: { readonly user: SupabaseUser | null };
      readonly error: SupabaseAuthError | null;
    }>;
  };
}

/**
 * Adapts Supabase's remote JWT verification endpoint to a vendor-neutral port.
 * Only the verified subject is returned. Supabase user/app metadata is not an
 * authorization source; tenant memberships and permissions must be resolved
 * separately by trusted server-side logic.
 */
export function createSupabaseTokenAuthenticator(
  client: SupabaseTokenVerificationClient,
): AccessTokenAuthenticator {
  return {
    async authenticate(accessToken) {
      if (accessToken.trim().length === 0) {
        return err({
          code: "authentication.missing_token",
          retryable: false,
        } satisfies AuthenticationError);
      }

      try {
        const { data, error } = await client.auth.getUser(accessToken);

        if (error) {
          const status = error.status;
          const retryable =
            status === undefined || status === 0 || status >= 500;

          if (retryable) {
            return err({
              code: "authentication.verification_unavailable",
              retryable: true,
            });
          }

          return err({
            code: "authentication.invalid_token",
            retryable: false,
          });
        }

        if (!data.user || data.user.id.trim().length === 0) {
          return err({
            code: "authentication.invalid_token",
            retryable: false,
          });
        }

        const principal: AuthenticatedPrincipal = {
          actorId: data.user.id,
          issuer: "supabase",
        };

        return ok(principal);
      } catch {
        // Do not include the bearer token or upstream response in error output.
        return err({
          code: "authentication.verification_unavailable",
          retryable: true,
        });
      }
    },
  };
}
