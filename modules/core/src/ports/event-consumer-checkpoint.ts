import { createPortToken } from "./token.js";
import type { Result } from "../contracts/result.js";

/**
 * Durable progress for one replay consumer.
 *
 * A missing checkpoint is represented by revision 0 and a null cursor.
 * Every successful compare-and-set advance increments the revision.
 */
export interface EventConsumerCheckpoint {
  readonly consumerId: string;
  readonly cursor: string | null;
  readonly revision: number;
  readonly updatedAt: string | null;
}

export interface AdvanceEventConsumerCheckpoint {
  readonly consumerId: string;
  /** Revision returned by load(); stale revisions are rejected. */
  readonly expectedRevision: number;
  /** Last event position fully applied by this consumer. */
  readonly cursor: string;
}

/**
 * Durable checkpoint storage.
 *
 * Projection writes and advance() must use the same PersistencePort transaction.
 * Consumers must apply every event through cursor before advancing to it.
 */
export interface EventConsumerCheckpointPort {
  load(consumerId: string): Promise<Result<EventConsumerCheckpoint>>;
  advance(input: AdvanceEventConsumerCheckpoint): Promise<Result<EventConsumerCheckpoint>>;
}

export const eventConsumerCheckpointPort =
  createPortToken<EventConsumerCheckpointPort>("core.event-consumer-checkpoint");
