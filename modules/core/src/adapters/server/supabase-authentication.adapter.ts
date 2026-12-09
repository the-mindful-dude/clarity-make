import { createSupabaseTokenAuthenticator } from "./supabase-token-authenticator.js";
import type { SupabaseTokenVerificationClient } from "./supabase-token-authenticator.js";

let resolvedClient: SupabaseTokenVerificationClient | undefined;

async function getVerificationClient(): Promise<SupabaseTokenVerificationClient> {
  if (resolvedClient) return resolvedClient;
  const { createSupabaseApiClient } = await import("@repo/auth/api");
  resolvedClient = createSupabaseApiClient();
  return resolvedClient;
}

const lazyVerificationClient: SupabaseTokenVerificationClient = {
  auth: {
    async getUser(jwt) {
      const client = await getVerificationClient();
      return client.auth.getUser(jwt);
    },
  },
};

/** Creates the Supabase token-verification adapter for a host composition root. */
export function createSupabaseAccessTokenAuthenticator() {
  return createSupabaseTokenAuthenticator(lazyVerificationClient);
}
