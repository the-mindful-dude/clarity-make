import type { Result } from "../index.js";

export interface RealtimeMessage {
  readonly channel: string;
  readonly event: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export type RealtimeTransportError = {
  readonly code: "realtime_transport.send_failed";
};

export interface RealtimeTransport {
  publish(message: RealtimeMessage): Promise<Result<void, RealtimeTransportError>>;
}

export interface RealtimeTableChangeSubscription {
  readonly channel: string;
  readonly schema: string;
  readonly table: string;
  readonly event: "*" | "INSERT" | "UPDATE" | "DELETE";
  readonly filter?: string;
}

/** Browser subscription contract for broadcast messages and database changes. */
export interface RealtimeSubscriber {
  subscribeBroadcast(
    channel: string,
    event: string,
    handler: (payload: Readonly<Record<string, unknown>>) => void,
  ): () => void;
  subscribeTableChanges(
    input: RealtimeTableChangeSubscription,
    handler: (change: unknown) => void,
  ): () => void;
}
