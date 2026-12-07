import { err, ok } from "../../index.js";
import type {
  RealtimeTransport,
  RealtimeTransportError,
} from "../../ports/realtime.js";

interface SupabaseBroadcastChannel {
  send(message: {
    readonly type: "broadcast";
    readonly event: string;
    readonly payload: Readonly<Record<string, unknown>>;
  }): Promise<unknown>;
}

export interface SupabaseRealtimeClient {
  channel(name: string): SupabaseBroadcastChannel;
}

/**
 * Adapts the Supabase broadcast API without exposing Supabase SDK types through
 * the core port. The client instance is injected by the composition boundary.
 */
export function createSupabaseRealtimeTransport(
  client: SupabaseRealtimeClient,
): RealtimeTransport {
  return {
    async publish(message) {
      try {
        const result = await client.channel(message.channel).send({
          type: "broadcast",
          event: message.event,
          payload: message.payload,
        });

        if (
          result === "error" ||
          result === "timed out" ||
          (typeof result === "object" &&
            result !== null &&
            "error" in result &&
            Boolean(result.error))
        ) {
          return err({
            code: "realtime_transport.send_failed",
          } satisfies RealtimeTransportError);
        }

        return ok(undefined);
      } catch {
        return err({
          code: "realtime_transport.send_failed",
        } satisfies RealtimeTransportError);
      }
    },
  };
}
