import { supabase } from "@neuron/auth/api";
import { createSupabaseRealtimeTransport } from "../client/supabase-realtime-transport.js";

/**
 * Server-side publisher using the repository Supabase API client. The client
 * uses the configured anon key; authorization and tenant-scoped channel policy
 * remain the responsibility of the trusted application boundary.
 */
export const supabaseRealtimeTransport =
  createSupabaseRealtimeTransport(supabase);
