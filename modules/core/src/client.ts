/**
 * Browser-safe core contracts and adapters. Keep server adapters and vendor
 * SDK imports out of this entry point.
 */
export * from "./index.js";
export { createFetchApiTransport } from "./adapters/client/fetch-api-transport.js";
export type { FetchApiTransportOptions } from "./adapters/client/fetch-api-transport.js";
export { createSupabaseRealtimeTransport } from "./adapters/client/supabase-realtime-transport.js";
export type { SupabaseRealtimeClient } from "./adapters/client/supabase-realtime-transport.js";
export { createSupabaseAuthSessionProvider } from "./adapters/client/supabase-auth-session.adapter.js";
export { createSupabaseRealtimeSubscriber } from "./adapters/client/supabase-realtime-subscriber.js";
export type { SupabaseRealtimeSubscriptionClient } from "./adapters/client/supabase-realtime-subscriber.js";
