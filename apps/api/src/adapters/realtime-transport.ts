import { createSupabaseRealtimeTransportAdapter } from "@repo/core/server";

/** API host composition selects the active server-side realtime provider here. */
export const realtimeTransport = createSupabaseRealtimeTransportAdapter();
