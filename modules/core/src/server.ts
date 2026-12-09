export * from "./index.js";
export type {
  AccessTokenAuthenticator,
  AuthenticationError,
  AuthenticatedPrincipal,
} from "./ports/authentication.js";
export { createSupabaseAccessTokenAuthenticator } from "./adapters/server/supabase-authentication.adapter.js";
export { createSupabaseTokenAuthenticator } from "./adapters/server/supabase-token-authenticator.js";
export type { SupabaseTokenVerificationClient } from "./adapters/server/supabase-token-authenticator.js";
export { createSupabaseRealtimeTransportAdapter } from "./adapters/server/supabase-realtime.adapter.js";

export type {
  AuthCookie,
  AuthCookieStore,
  AuthServerSessionProvider,
} from "./ports/auth-server-session.js";
export { authServerSessionProviderPort } from "./ports/auth-server-session.js";
export { createSupabaseServerAuthProvider } from "./adapters/server/supabase-auth-session.adapter.js";
