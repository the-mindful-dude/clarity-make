import type { DomainEvent } from "../contracts/events.js";
import type { Result } from "../contracts/result.js";
import { createPortToken } from "./token.js";

export interface LeasedOutboxEvent {
  readonly event: DomainEvent;
  /** Opaque token that prevents an expired worker from acknowledging a newer lease. */
  readonly leaseToken: string;
  /** Number of delivery attempts, including the current claim. */
  readonly attempts: number;
}

export interface ReplayPublishedEvents {
  /** Opaque keyset cursor returned by the previous page, when present. */
  readonly after?: string | null;
  readonly limit: number;
}

export interface PublishedOutboxEventPage {
  readonly events: readonly DomainEvent[];
  /** Cursor for fetching another page; null when this page exhausted the current scan. */
  readonly nextCursor: string | null;
  /** Last processed position, suitable for durable consumer checkpointing even on the final page. */
  readonly checkpointCursor: string | null;
  readonly hasMore: boolean;
}

export interface ClaimedOutboxBatch {
  readonly events: readonly LeasedOutboxEvent[];
  readonly exhaustedCount: number;
}

export interface ClaimOutboxEvents {
  readonly limit: number;
  readonly leaseDurationMs: number;
  /** Terminalize pending/expired claims that have exhausted this attempt budget. */
  readonly maxAttempts: number;
}

/**
 * Durable storage contract for transactional event delivery.
 *
 * Implementations must claim records atomically, make enqueue idempotent by
 * event ID, and require the current lease token for every terminal/retry update.
 */
/** Aggregate-only operational view; no event IDs, payloads, or tenant data are exposed. */
export interface EventOutboxHealthSnapshot {
  readonly pendingCount: number;
  readonly processingCount: number;
  readonly publishedCount: number;
  readonly failedCount: number;
  readonly readyPendingCount: number;
  readonly expiredLeaseCount: number;
  readonly retryExhaustedCount: number;
  readonly oldestPendingAgeMs: number;
  readonly oldestProcessingAgeMs: number;
  readonly oldestFailedAgeMs: number;
}

export interface EventOutboxHealthReader {
  read(): Promise<Result<EventOutboxHealthSnapshot>>;
}

export interface EventOutboxPort {
  enqueue(event: DomainEvent): Promise<Result<void>>;

  claim(input: ClaimOutboxEvents): Promise<Result<readonly LeasedOutboxEvent[]>>;
  /** Optional richer claim contract for implementations that report atomic terminal transitions. */
  claimWithSummary?(input: ClaimOutboxEvents): Promise<Result<ClaimedOutboxBatch>>;

  replayPublished(input: ReplayPublishedEvents): Promise<Result<PublishedOutboxEventPage>>;

  /** Extend the current unexpired lease before and throughout an external publish. */
  renewLease(eventId: string, leaseToken: string, leaseDurationMs: number): Promise<Result<void>>;

  markPublished(eventId: string, leaseToken: string): Promise<Result<void>>;

  reschedule(
    eventId: string,
    leaseToken: string,
    delayMs: number,
    failureCode: string
  ): Promise<Result<void>>;

  markFailed(
    eventId: string,
    leaseToken: string,
    failureCode: string
  ): Promise<Result<void>>;
}

export const eventOutboxPort = createPortToken<EventOutboxPort>("core.event-outbox");
