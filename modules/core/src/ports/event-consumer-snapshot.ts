import { createPortToken } from "./token.js";
import type { Result } from "../contracts/result.js";

/** Versioned, durable projection state captured at a fully-applied replay cursor. */
export interface EventConsumerSnapshot {
  readonly consumerId: string;
  readonly schemaVersion: number;
  readonly cursor: string;
  readonly state: unknown;
  readonly revision: number;
  readonly updatedAt: string;
}
export interface SaveEventConsumerSnapshot {
  readonly consumerId: string;
  readonly schemaVersion: number;
  readonly cursor: string;
  readonly state: unknown;
  readonly expectedRevision: number;
}
export interface EventConsumerSnapshotPort {
  load(consumerId: string): Promise<Result<EventConsumerSnapshot | null>>;
  save(input: SaveEventConsumerSnapshot): Promise<Result<EventConsumerSnapshot>>;
}
export const eventConsumerSnapshotPort =
  createPortToken<EventConsumerSnapshotPort>("core.event-consumer-snapshot");
