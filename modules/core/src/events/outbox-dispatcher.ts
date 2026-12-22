import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { DomainEvent } from "../contracts/events.js";
import type { EventTransportPort } from "../ports/event-transport.js";
import type { EventOutboxPort, LeasedOutboxEvent } from "../ports/event-outbox.js";
import { runWithLeaseHeartbeat } from "./lease-heartbeat.js";

export interface EventOutboxDispatcherOptions {
  readonly outbox: EventOutboxPort;
  readonly transport: EventTransportPort;
  readonly channelForEvent: (event: DomainEvent) => string;
  readonly retryDelayMs?: (attempts: number) => number;
  /** Maximum simultaneous transport and acknowledgement operations. Defaults to 10. */
  readonly maxConcurrency?: number;
  /** Maximum total transport attempts before the database dead-letters an event. Defaults to 8. */
  readonly maxAttempts?: number;
}

export interface DispatchBatchInput {
  readonly limit: number;
  readonly leaseDurationMs: number;
}

export interface DispatchBatchSummary {
  readonly claimed: number;
  readonly published: number;
  readonly rescheduled: number;
  readonly deadLettered: number;
  readonly failed: number;
}

export interface EventOutboxDispatcher {
  dispatchBatch(input: DispatchBatchInput): Promise<Result<DispatchBatchSummary>>;
}

const DEFAULT_RETRY_BASE_MS = 1_000;
const DEFAULT_RETRY_MAX_MS = 5 * 60_000;
const DEFAULT_MAX_CONCURRENCY = 10;
const MAX_ALLOWED_CONCURRENCY = 100;
const MAX_BATCH_LIMIT = 500;
const DEFAULT_MAX_ATTEMPTS = 8;
const MAX_ALLOWED_ATTEMPTS = 20;

function defaultRetryDelay(attempts: number): number {
  const exponent = Math.max(0, Math.min(attempts - 1, 20));
  return Math.min(DEFAULT_RETRY_BASE_MS * (2 ** exponent), DEFAULT_RETRY_MAX_MS);
}

function transportFailure(): ApplicationError {
  return {
    code: "EVENT_TRANSPORT_UNAVAILABLE",
    message: "The event transport is unavailable. Retry the operation.",
    retryable: true
  };
}

async function dispatchOne(
  record: LeasedOutboxEvent,
  options: EventOutboxDispatcherOptions,
  retryDelayMs: (attempts: number) => number,
  leaseDurationMs: number
): Promise<Pick<DispatchBatchSummary, "published" | "rescheduled" | "deadLettered" | "failed">> {
  if (options.outbox.renewLease) {
    try {
      const renewed = await options.outbox.renewLease(record.event.id, record.leaseToken, leaseDurationMs);
      if (!renewed.ok) return { published: 0, rescheduled: 0, deadLettered: 0, failed: 1 };
    } catch {
      return { published: 0, rescheduled: 0, deadLettered: 0, failed: 1 };
    }
  }
  const delivery = await runWithLeaseHeartbeat({
    leaseDurationMs,
    renewLease: async () => options.outbox.renewLease
      ? options.outbox.renewLease(record.event.id, record.leaseToken, leaseDurationMs)
      : success(undefined),
    action: async (): Promise<Result<void>> => {
      try {
        return await options.transport.publish(options.channelForEvent(record.event), record.event);
      } catch {
        return failure(transportFailure());
      }
    }
  });
  if (delivery.leaseLost) return { published: 0, rescheduled: 0, deadLettered: 0, failed: 1 };
  const result = delivery.value;

  if (result.ok) {
    try {
      const acknowledgement = await options.outbox.markPublished(
        record.event.id,
        record.leaseToken
      );
      return acknowledgement.ok
        ? { published: 1, rescheduled: 0, deadLettered: 0, failed: 0 }
        : { published: 0, rescheduled: 0, deadLettered: 0, failed: 1 };
    } catch {
      return { published: 0, rescheduled: 0, deadLettered: 0, failed: 1 };
    }
  }

  if (!result.error.retryable) {
    try {
      const terminal = await options.outbox.markFailed(
        record.event.id,
        record.leaseToken,
        result.error.code
      );
      return terminal.ok
        ? { published: 0, rescheduled: 0, deadLettered: 1, failed: 0 }
        : { published: 0, rescheduled: 0, deadLettered: 0, failed: 1 };
    } catch {
      return { published: 0, rescheduled: 0, deadLettered: 0, failed: 1 };
    }
  }

  let delay: number;
  try {
    delay = retryDelayMs(record.attempts);
  } catch {
    // A faulty custom retry policy must not reject the whole batch. Fall back
    // to the bounded built-in policy so this lease can still be rescheduled.
    delay = defaultRetryDelay(record.attempts);
  }
  if (!Number.isFinite(delay) || delay < 0) {
    // Invalid custom values are no safer than a thrown policy: preserve progress
    // by using the same bounded fallback rather than leaving the lease to expire.
    delay = defaultRetryDelay(record.attempts);
  }
  try {
    const scheduled = await options.outbox.reschedule(
      record.event.id,
      record.leaseToken,
      delay,
      result.error.code
    );
    return scheduled.ok
      ? { published: 0, rescheduled: 1, deadLettered: 0, failed: 0 }
      : { published: 0, rescheduled: 0, deadLettered: 0, failed: 1 };
  } catch {
    return { published: 0, rescheduled: 0, deadLettered: 0, failed: 1 };
  }
}

/**
 * Dispatches leased outbox records with at-least-once delivery semantics.
 * A successful transport publish followed by a failed acknowledgement can
 * produce a duplicate on lease expiry; consumers must therefore be idempotent.
 */
export function createEventOutboxDispatcher(options: EventOutboxDispatcherOptions): EventOutboxDispatcher {
  const retryDelayMs = options.retryDelayMs ?? defaultRetryDelay;
  const maxConcurrency = options.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;

  return {
    async dispatchBatch(input: DispatchBatchInput): Promise<Result<DispatchBatchSummary>> {
      if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > MAX_BATCH_LIMIT
        || !Number.isFinite(input.leaseDurationMs) || input.leaseDurationMs <= 0
        || !Number.isInteger(maxConcurrency) || maxConcurrency < 1
        || maxConcurrency > MAX_ALLOWED_CONCURRENCY
        || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_ALLOWED_ATTEMPTS) {
        return failure({
          code: "INVALID_OUTBOX_CLAIM",
          message: "The outbox batch limit must be between 1 and 500, the lease duration must be positive, and dispatcher concurrency must be between 1 and 100.",
          retryable: false
        });
      }

      let claimed: Result<readonly LeasedOutboxEvent[]>;
      let exhaustedCount = 0;
      try {
        if (options.outbox.claimWithSummary) {
          const batch = await options.outbox.claimWithSummary({ limit: input.limit, leaseDurationMs: input.leaseDurationMs, maxAttempts });
          if (!batch.ok) return failure(batch.error);
          claimed = success(batch.value.events);
          exhaustedCount = batch.value.exhaustedCount;
        } else {
          claimed = await options.outbox.claim({ limit: input.limit, leaseDurationMs: input.leaseDurationMs, maxAttempts });
        }
      } catch {
        return failure({
          code: "OUTBOX_CLAIM_FAILED",
          message: "Outbox events could not be claimed.",
          retryable: true
        });
      }

      if (!claimed.ok) return failure(claimed.error);

      const outcomes: Awaited<ReturnType<typeof dispatchOne>>[] = [];
      let nextIndex = 0;
      const workerCount = Math.min(maxConcurrency, claimed.value.length);
      await Promise.all(Array.from({ length: workerCount }, async () => {
        while (nextIndex < claimed.value.length) {
          const index = nextIndex++;
          const record = claimed.value[index];
          if (record) outcomes[index] = await dispatchOne(record, options, retryDelayMs, input.leaseDurationMs);
        }
      }));
      return success(outcomes.reduce<DispatchBatchSummary>((summary, outcome) => ({
        claimed: summary.claimed,
        published: summary.published + outcome.published,
        rescheduled: summary.rescheduled + outcome.rescheduled,
        deadLettered: summary.deadLettered + outcome.deadLettered,
        failed: summary.failed + outcome.failed
      }), {
        claimed: claimed.value.length,
        published: 0,
        rescheduled: 0,
        deadLettered: exhaustedCount,
        failed: 0
      }));
    }
  };
}
