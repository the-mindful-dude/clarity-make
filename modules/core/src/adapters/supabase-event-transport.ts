import { createSupabaseApiClient } from "@neuron/auth/server";
import type { DomainEvent } from "../contracts/events.js";
import { failure, success } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type { EventTransportPort } from "../ports/event-transport.js";

export interface SupabaseBroadcastMessage {
  readonly type: "broadcast";
  readonly event: string;
  readonly payload: unknown;
}

export interface SupabaseBroadcastChannel {
  on(
    type: "broadcast",
    filter: { readonly event: string },
    handler: (message: { readonly payload: unknown }) => void
  ): SupabaseBroadcastChannel;
  send(message: SupabaseBroadcastMessage): Promise<string>;
  subscribe(callback: (status: string) => void): SupabaseBroadcastChannel;
}

export interface SupabaseRealtimeClient {
  channel(name: string): SupabaseBroadcastChannel;
  removeChannel(channel: SupabaseBroadcastChannel): Promise<string>;
}

export interface SupabaseEventTransportOptions {
  readonly onHandlerError?: (error: unknown) => void;
}

function isDomainEvent<TType extends string, TPayload>(
  value: unknown,
  expectedType: TType
): value is DomainEvent<TType, TPayload> {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return candidate.type === expectedType
    && typeof candidate.id === "string"
    && Number.isInteger(candidate.version)
    && typeof candidate.occurredAt === "string"
    && typeof candidate.correlationId === "string"
    && "payload" in candidate;
}

/**
 * Channel cleanup is best-effort. Supabase clients and injected test clients
 * may throw before returning a promise, or return a promise that rejects.
 */
function safeRemoveChannel(
  client: SupabaseRealtimeClient,
  channel: SupabaseBroadcastChannel
): void {
  try {
    void Promise.resolve(client.removeChannel(channel)).catch(() => undefined);
  } catch {
    // Cleanup must never replace the result of the primary operation.
  }
}

function reportHandlerError(
  reporter: SupabaseEventTransportOptions["onHandlerError"],
  error: unknown
): void {
  try {
    reporter?.(error);
  } catch {
    // An observer must not break delivery to other realtime callbacks.
  }
}

function subscriptionFailure(): Result<never> {
  return failure({
    code: "EVENT_SUBSCRIPTION_FAILED",
    message: "The event subscription could not be established.",
    retryable: false
  });
}

/** Bridges typed, versioned core events to Supabase broadcast channels. */
export function createSupabaseEventTransport(
  client: SupabaseRealtimeClient = createSupabaseApiClient() as unknown as SupabaseRealtimeClient,
  options: SupabaseEventTransportOptions = {}
): EventTransportPort {
  return {
    async publish<TType extends string, TPayload>(
      channelName: string,
      event: DomainEvent<TType, TPayload>
    ): Promise<Result<void>> {
      let channel: SupabaseBroadcastChannel | undefined;
      try {
        channel = client.channel(channelName);
        const status = await channel.send({
          type: "broadcast",
          event: event.type,
          payload: event
        });
        if (status === "ok") return success(undefined);
        return failure({
          code: "EVENT_TRANSPORT_FAILED",
          message: "The event could not be delivered.",
          retryable: status === "timed out"
        });
      } catch {
        return failure({
          code: "EVENT_TRANSPORT_UNAVAILABLE",
          message: "The event transport is unavailable. Retry the operation.",
          retryable: true
        });
      } finally {
        if (channel) safeRemoveChannel(client, channel);
      }
    },

    async subscribe<TType extends string, TPayload>(
      channelName: string,
      eventType: TType,
      handler: (event: DomainEvent<TType, TPayload>) => void | Promise<void>
    ): Promise<Result<() => void>> {
      let channel: SupabaseBroadcastChannel;
      try {
        channel = client.channel(channelName);
      } catch {
        return subscriptionFailure();
      }

      return new Promise((resolve) => {
        let settled = false;

        const fail = (retryable = false): void => {
          if (settled) return;
          settled = true;
          safeRemoveChannel(client, channel);
          resolve(failure({
            code: "EVENT_SUBSCRIPTION_FAILED",
            message: "The event subscription could not be established.",
            retryable
          }));
        };

        try {
          channel.on("broadcast", { event: eventType }, ({ payload }) => {
            if (!isDomainEvent<TType, TPayload>(payload, eventType)) return;
            try {
              void Promise.resolve(handler(payload)).catch((error: unknown) => {
                reportHandlerError(options.onHandlerError, error);
              });
            } catch (error) {
              reportHandlerError(options.onHandlerError, error);
            }
          });

          channel.subscribe((status) => {
            if (settled) return;
            if (status === "SUBSCRIBED") {
              settled = true;
              let active = true;
              resolve(success(() => {
                if (!active) return;
                active = false;
                safeRemoveChannel(client, channel);
              }));
              return;
            }

            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
              fail(status === "TIMED_OUT");
            }
          });
        } catch {
          fail();
        }
      });
    }
  };
}
