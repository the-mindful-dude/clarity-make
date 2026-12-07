import { createSupabaseRealtimeTransport } from "../client/supabase-realtime-transport.js";
import type { SupabaseRealtimeClient } from "../client/supabase-realtime-transport.js";
import type { RealtimeMessage, RealtimeTransport } from "../../ports/realtime.js";

let resolvedTransport: RealtimeTransport | undefined;

async function getTransport(): Promise<RealtimeTransport> {
  if (resolvedTransport) return resolvedTransport;
  const { createSupabaseApiClient } = await import("@neuron/auth/api");
  const client = createSupabaseApiClient() as unknown as SupabaseRealtimeClient;
  resolvedTransport = createSupabaseRealtimeTransport(client);
  return resolvedTransport;
}

/**
 * Server-side publisher. Supabase SDK initialization is deferred until the
 * first publish; authorization and tenant-scoped channel policy remain the
 * responsibility of the trusted application boundary.
 */
export const supabaseRealtimeTransport: RealtimeTransport = {
  async publish(message: RealtimeMessage) {
    return (await getTransport()).publish(message);
  },
};
