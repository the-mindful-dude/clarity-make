import type { Result } from "../index.js";

export interface AuthenticatedPrincipal {
  readonly actorId: string;
  readonly issuer: "supabase";
  readonly role?: string;
  readonly appMetadataRole?: string;
}

export type AuthenticationError =
  | { readonly code: "authentication.missing_token"; readonly retryable: false }
  | { readonly code: "authentication.invalid_token"; readonly retryable: false }
  | { readonly code: "authentication.verification_unavailable"; readonly retryable: true };

export interface AccessTokenAuthenticator {
  authenticate(
    accessToken: string,
  ): Promise<Result<AuthenticatedPrincipal, AuthenticationError>>;
}
