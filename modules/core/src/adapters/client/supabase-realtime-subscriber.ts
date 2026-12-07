import { createClient } from "@neuron/auth/client";
import type {
  RealtimeSubscriber,
  RealtimeTableChangeSubscription,
} from "../../ports/realtime.js";

interface SupabaseRealtimeChannel {
  on(
    type: "broadcast",
    filter: { readonly event: string },
    callback: (message: { readonly payload: unknown }) => void,
  ): SupabaseRealtimeChannel;
  on(
    type: "postgres_changes",
    filter: {
      readonly event: RealtimeTableChangeSubscription["event"];
      readonly schema: string;
      readonly table: string;
      readonly filter?: string;
    },
    callback: (change: unknown) => void,
  ): SupabaseRealtimeChannel;
  subscribe(): unknown;
}

export interface SupabaseRealtimeSubscriptionClient {
  channel(name: string): SupabaseRealtimeChannel;
  removeChannel(channel: SupabaseRealtimeChannel): unknown;
}

function isPayloadRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function removeChannel(
  client: SupabaseRealtimeSubscriptionClient,
  channel: SupabaseRealtimeChannel,
): void {
  try {
    void Promise.resolve(client.removeChannel(channel)).catch(() => undefined);
  } catch {
    // Cleanup must not surface provider-specific errors into component teardown.
  }
}

/** Browser-only Supabase subscription adapter; SDK types remain in core. */
export function createSupabaseRealtimeSubscriber(
  client?: SupabaseRealtimeSubscriptionClient,
): RealtimeSubscriber {
  let resolvedClient = client;
  const getClient = () =>
    resolvedClient ??= createClient() as unknown as SupabaseRealtimeSubscriptionClient;

  return {
    subscribeBroadcast(channelName, event, handler) {
      const client = getClient();
      const channel = client
        .channel(channelName)
        .on("broadcast", { event }, ({ payload }) => {
          if (isPayloadRecord(payload)) handler(payload);
        });
      channel.subscribe();
      return () => removeChannel(client, channel);
    },

    subscribeTableChanges(input, handler) {
      const client = getClient();
      const channel = client
        .channel(input.channel)
        .on(
          "postgres_changes",
          {
            event: input.event,
            schema: input.schema,
            table: input.table,
            ...(input.filter !== undefined ? { filter: input.filter } : {}),
          },
          handler,
        );
      channel.subscribe();
      return () => removeChannel(client, channel);
    },
  };
}
