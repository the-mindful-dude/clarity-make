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
