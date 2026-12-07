/**
 * Browser-safe core contracts and adapters. Keep server adapters and vendor
 * SDK imports out of this entry point.
 */
export * from "./index.js";
export type { ApiRequest, ApiResponse, ApiTransport, ApiTransportError } from "./ports/http.js";
export type { RealtimeMessage, RealtimeTransport, RealtimeTransportError } from "./ports/realtime.js";
export { createFetchApiTransport } from "./adapters/client/fetch-api-transport.js";
export type { FetchApiTransportOptions } from "./adapters/client/fetch-api-transport.js";
export { createSupabaseRealtimeTransport } from "./adapters/client/supabase-realtime-transport.js";
export type { SupabaseRealtimeClient } from "./adapters/client/supabase-realtime-transport.js";
