export * from "./index.js";
export type {
  AccessTokenAuthenticator,
  AuthenticationError,
  AuthenticatedPrincipal,
} from "./ports/authentication.js";
export { supabaseTokenAuthenticator } from "./adapters/server/supabase-authentication.adapter.js";
export { createSupabaseTokenAuthenticator } from "./adapters/server/supabase-token-authenticator.js";
export type { SupabaseTokenVerificationClient } from "./adapters/server/supabase-token-authenticator.js";
export { supabaseRealtimeTransport } from "./adapters/server/supabase-realtime.adapter.js";
