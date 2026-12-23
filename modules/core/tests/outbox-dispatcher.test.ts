import { describe, expect, it, vi } from "vitest";
import { failure, success } from "../src/contracts/result.js";
import type { DomainEvent } from "../src/contracts/events.js";
import type { EventOutboxPort, LeasedOutboxEvent } from "../src/ports/event-outbox.js";
import type { EventTransportPort } from "../src/ports/event-transport.js";
import { createEventOutboxDispatcher } from "../src/events/outbox-dispatcher.js";

const event: DomainEvent<"project.updated.v1", { projectId: string }> = {
  id: "event-1",
  type: "project.updated.v1",
  version: 1,
  occurredAt: "2026-12-12T00:00:00.000Z",
  correlationId: "request-1",
  payload: { projectId: "project-1" }
};

function setup(overrides: {
  publish?: EventTransportPort["publish"];
  claim?: EventOutboxPort["claim"];
  markPublished?: EventOutboxPort["markPublished"];
  renewLease?: NonNullable<EventOutboxPort["renewLease"]>;
  reschedule?: EventOutboxPort["reschedule"];
  markFailed?: EventOutboxPort["markFailed"];
  maxConcurrency?: number;
  retryDelayMs?: (attempts: number) => number;
  maxAttempts?: number;
} = {}) {
  const record: LeasedOutboxEvent = {
    event,
    leaseToken: "lease-1",
    attempts: 2
  };
  const outbox: EventOutboxPort = {
    enqueue: vi.fn(async () => success(undefined)),
    claim: overrides.claim ?? vi.fn(async () => success([record])),
    replayPublished: vi.fn(async () => success({ events: [], nextCursor: null, checkpointCursor: null, hasMore: false })),
    renewLease: overrides.renewLease ?? vi.fn(async () => success(undefined)),
    markPublished: overrides.markPublished ?? vi.fn(async () => success(undefined)),
    reschedule: overrides.reschedule ?? vi.fn(async () => success(undefined)),
    markFailed: overrides.markFailed ?? vi.fn(async () => success(undefined))
  };
  const transport: EventTransportPort = {
    publish: overrides.publish ?? vi.fn(async () => success(undefined)),
    subscribe: vi.fn(async () => success(() => undefined))
  };
  const dispatcher = createEventOutboxDispatcher({
    outbox,
    transport,
    channelForEvent: () => "projects:project-1",
    ...(overrides.maxConcurrency !== undefined ? { maxConcurrency: overrides.maxConcurrency } : {}),
    ...(overrides.retryDelayMs !== undefined ? { retryDelayMs: overrides.retryDelayMs } : {}),
    ...(overrides.maxAttempts !== undefined ? { maxAttempts: overrides.maxAttempts } : {})
  });
  return { dispatcher, outbox, transport, record };
}

describe("core event outbox dispatcher", () => {
  it("publishes and acknowledges with the current lease token", async () => {
    const { dispatcher, outbox, transport, record } = setup();

    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(success({
        claimed: 1, published: 1, rescheduled: 0, deadLettered: 0, failed: 0
      }));
    expect(transport.publish).toHaveBeenCalledWith("projects:project-1", event);
    expect(outbox.renewLease).toHaveBeenCalledWith(event.id, record.leaseToken, 30_000);
    expect(outbox.markPublished).toHaveBeenCalledWith(event.id, record.leaseToken);
  });

  it("renews the active lease immediately before publishing", async () => {
    const order: string[] = [];
    const renewLease = vi.fn(async () => { order.push("renew"); return success(undefined); });
    const publish = vi.fn(async () => { order.push("publish"); return success(undefined); });
    const { dispatcher, outbox } = setup({ renewLease, publish });
    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 45_000 })).resolves.toEqual(success({ claimed: 1, published: 1, rescheduled: 0, deadLettered: 0, failed: 0 }));
    expect(renewLease).toHaveBeenCalledWith(event.id, "lease-1", 45_000);
    expect(order).toEqual(["renew", "publish"]);
    expect(outbox.markPublished).toHaveBeenCalledWith(event.id, "lease-1");
  });

  it("keeps the lease renewed while a slow transport publish is still running", async () => {
    vi.useFakeTimers();
    try {
      let finishPublish!: (value: ReturnType<typeof success<void>>) => void;
      let started!: () => void;
      const publishStarted = new Promise<void>(resolve => { started = resolve; });
      const publish = vi.fn(() => {
        started();
        return new Promise<ReturnType<typeof success<void>>>(resolve => { finishPublish = resolve; });
      });
      const renewLease = vi.fn(async () => success(undefined));
      const { dispatcher } = setup({ publish, renewLease });
      const dispatch = dispatcher.dispatchBatch({ limit: 1, leaseDurationMs: 900 });
      await publishStarted;
      await vi.advanceTimersByTimeAsync(1_800);
      expect(renewLease).toHaveBeenCalledTimes(7);
      finishPublish(success(undefined));
      await expect(dispatch).resolves.toEqual(success({ claimed: 1, published: 1, rescheduled: 0, deadLettered: 0, failed: 0 }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not acknowledge or reschedule when a heartbeat loses the lease during publish", async () => {
    vi.useFakeTimers();
    try {
      let finishPublish!: (value: ReturnType<typeof success<void>>) => void;
      let started!: () => void;
      const publishStarted = new Promise<void>(resolve => { started = resolve; });
      const renewLease = vi.fn()
        .mockResolvedValueOnce(success(undefined))
        .mockResolvedValueOnce(failure({ code: "OUTBOX_LEASE_LOST", message: "Lease lost", retryable: false }));
      const publish = vi.fn(() => {
        started();
        return new Promise<ReturnType<typeof success<void>>>(resolve => { finishPublish = resolve; });
      });
      const { dispatcher, outbox } = setup({ publish, renewLease });
      const dispatch = dispatcher.dispatchBatch({ limit: 1, leaseDurationMs: 900 });
      await publishStarted;
      await vi.advanceTimersByTimeAsync(300);
      finishPublish(success(undefined));
      await expect(dispatch).resolves.toEqual(success({ claimed: 1, published: 0, rescheduled: 0, deadLettered: 0, failed: 1 }));
      expect(outbox.markPublished).not.toHaveBeenCalled();
      expect(outbox.reschedule).not.toHaveBeenCalled();
      expect(outbox.markFailed).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not publish when the lease cannot be renewed", async () => {
    const publish = vi.fn(async () => success(undefined));
    const { dispatcher, outbox } = setup({ renewLease: vi.fn(async () => failure({ code: "OUTBOX_LEASE_LOST", message: "Lease lost", retryable: false })), publish });
    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 })).resolves.toEqual(success({ claimed: 1, published: 0, rescheduled: 0, deadLettered: 0, failed: 1 }));
    expect(publish).not.toHaveBeenCalled();
    expect(outbox.markPublished).not.toHaveBeenCalled();
  });

  it("reschedules retryable delivery failures with exponential backoff", async () => {
    const { dispatcher, outbox, record } = setup({
      publish: vi.fn(async () => failure({
        code: "EVENT_TRANSPORT_UNAVAILABLE",
        message: "Unavailable",
        retryable: true
      }))
    });

    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(success({
        claimed: 1, published: 0, rescheduled: 1, deadLettered: 0, failed: 0
      }));
    expect(outbox.reschedule).toHaveBeenCalledWith(
      event.id,
      record.leaseToken,
      2_000,
      "EVENT_TRANSPORT_UNAVAILABLE"
    );
  });

  it("dead-letters non-retryable delivery failures", async () => {
    const { dispatcher, outbox, record } = setup({
      publish: vi.fn(async () => failure({
        code: "EVENT_REJECTED",
        message: "Rejected",
        retryable: false
      }))
    });

    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(success({
        claimed: 1, published: 0, rescheduled: 0, deadLettered: 1, failed: 0
      }));
    expect(outbox.markFailed).toHaveBeenCalledWith(
      event.id,
      record.leaseToken,
      "EVENT_REJECTED"
    );
  });

  it("converts thrown transport errors into retryable failures", async () => {
    const { dispatcher, outbox } = setup({
      publish: vi.fn(async () => { throw new Error("network failure"); })
    });

    await dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 });
    expect(outbox.reschedule).toHaveBeenCalledWith(
      event.id,
      "lease-1",
      2_000,
      "EVENT_TRANSPORT_UNAVAILABLE"
    );
  });

  it("returns a safe error when claiming fails", async () => {
    const { dispatcher } = setup({
      claim: vi.fn(async () => failure({
        code: "DB_UNAVAILABLE",
        message: "Unavailable",
        retryable: true
      }))
    });

    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(failure({
        code: "DB_UNAVAILABLE",
        message: "Unavailable",
        retryable: true
      }));
  });

  it("passes the configured retry ceiling into the atomic database claim", async () => {
    const claim = vi.fn(async () => success([]));
    const { dispatcher } = setup({ claim, maxAttempts: 4 });
    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(success({ claimed: 0, published: 0, rescheduled: 0, deadLettered: 0, failed: 0 }));
    expect(claim).toHaveBeenCalledWith({ limit: 10, leaseDurationMs: 30_000, maxAttempts: 4 });
  });

  it.each([0, -1, 1.5, 21])("rejects invalid retry ceilings %s before claiming", async maxAttempts => {
    const { dispatcher, outbox } = setup({ maxAttempts });
    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toMatchObject({ ok: false, error: { code: "INVALID_OUTBOX_CLAIM" } });
    expect(outbox.claim).not.toHaveBeenCalled();
  });

  it("rejects invalid claim bounds before accessing the outbox", async () => {
    const { dispatcher, outbox } = setup();

    await expect(dispatcher.dispatchBatch({ limit: 0, leaseDurationMs: 30_000 }))
      .resolves.toMatchObject({ ok: false, error: { code: "INVALID_OUTBOX_CLAIM" } });
    expect(outbox.claim).not.toHaveBeenCalled();
  });

  it("rejects batches above the supported maximum before claiming", async () => {
    const { dispatcher, outbox } = setup();

    await expect(dispatcher.dispatchBatch({ limit: 501, leaseDurationMs: 30_000 }))
      .resolves.toMatchObject({ ok: false, error: { code: "INVALID_OUTBOX_CLAIM" } });
    expect(outbox.claim).not.toHaveBeenCalled();
  });

  it("falls back to the bounded retry policy when a custom retry policy throws", async () => {
    const { dispatcher, outbox } = setup({
      retryDelayMs: () => { throw new Error("retry policy failure"); },
      publish: vi.fn(async () => failure({
        code: "EVENT_TRANSPORT_UNAVAILABLE",
        message: "Unavailable",
        retryable: true
      }))
    });

    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(success({
        claimed: 1, published: 0, rescheduled: 1, deadLettered: 0, failed: 0
      }));
    expect(outbox.reschedule).toHaveBeenCalledWith(
      event.id,
      "lease-1",
      2_000,
      "EVENT_TRANSPORT_UNAVAILABLE"
    );
  });

  it("uses a configured custom retry delay", async () => {
    const retryDelayMs = vi.fn(() => 2_500);
    const { dispatcher, outbox, record } = setup({
      retryDelayMs,
      publish: vi.fn(async () => failure({
        code: "EVENT_TRANSPORT_UNAVAILABLE",
        message: "Unavailable",
        retryable: true
      }))
    });

    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(success({
        claimed: 1, published: 0, rescheduled: 1, deadLettered: 0, failed: 0
      }));
    expect(retryDelayMs).toHaveBeenCalledWith(record.attempts);
    expect(outbox.reschedule).toHaveBeenCalledWith(
      event.id,
      record.leaseToken,
      2_500,
      "EVENT_TRANSPORT_UNAVAILABLE"
    );
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])(
    "falls back to bounded backoff when a custom retry policy returns %s",
    async invalidDelay => {
      const { dispatcher, outbox, record } = setup({
        retryDelayMs: () => invalidDelay,
        publish: vi.fn(async () => failure({
          code: "EVENT_TRANSPORT_UNAVAILABLE",
          message: "Unavailable",
          retryable: true
        }))
      });

      await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
        .resolves.toEqual(success({
          claimed: 1, published: 0, rescheduled: 1, deadLettered: 0, failed: 0
        }));
      expect(outbox.reschedule).toHaveBeenCalledWith(
        event.id,
        record.leaseToken,
        2_000,
        "EVENT_TRANSPORT_UNAVAILABLE"
      );
    }
  );

  it("bounds concurrent transport work while processing the complete claimed batch", async () => {
    let active = 0;
    let peak = 0;
    const records = Array.from({ length: 7 }, (_, index): LeasedOutboxEvent => ({
      event: { ...event, id: `event-${index}` },
      leaseToken: `lease-${index}`,
      attempts: 1
    }));
    const { dispatcher, transport } = setup({
      maxConcurrency: 2,
      claim: vi.fn(async () => success(records)),
      publish: vi.fn(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise(resolve => setTimeout(resolve, 0));
        active -= 1;
        return success(undefined);
      })
    });

    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(success({
        claimed: 7, published: 7, rescheduled: 0, deadLettered: 0, failed: 0
      }));
    expect(transport.publish).toHaveBeenCalledTimes(7);
    expect(peak).toBe(2);
  });

  it.each([0, -1, 1.5, 101])("rejects invalid dispatcher concurrency %s before claiming", async maxConcurrency => {
    const { dispatcher, outbox } = setup({ maxConcurrency });

    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toMatchObject({ ok: false, error: { code: "INVALID_OUTBOX_CLAIM" } });
    expect(outbox.claim).not.toHaveBeenCalled();
  });

  it("counts stale lease acknowledgement conflicts as failures", async () => {
    const { dispatcher } = setup({
      markPublished: vi.fn(async () => failure({
        code: "OUTBOX_LEASE_LOST",
        message: "Lease lost",
        retryable: false
      }))
    });

    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(success({
        claimed: 1, published: 0, rescheduled: 0, deadLettered: 0, failed: 1
      }));
  });
  it("includes database-side retry exhaustion in the batch dead-letter count", async () => {
    const record: LeasedOutboxEvent = { event, leaseToken: "lease-1", attempts: 2 };
    const claimWithSummary = vi.fn(async () => success({ events: [record], exhaustedCount: 3 }));
    const transport: EventTransportPort = { publish: vi.fn(async () => success(undefined)), subscribe: vi.fn(async () => success(() => undefined)) };
    const dispatcher = createEventOutboxDispatcher({
      outbox: {
        enqueue: vi.fn(async () => success(undefined)), claim: vi.fn(async () => success([record])),
        claimWithSummary, replayPublished: vi.fn(async () => success({ events: [], nextCursor: null, checkpointCursor: null, hasMore: false })),
        renewLease: vi.fn(async () => success(undefined)),
        markPublished: vi.fn(async () => success(undefined)), reschedule: vi.fn(async () => success(undefined)),
        markFailed: vi.fn(async () => success(undefined))
      },
      transport, channelForEvent: () => "projects:project-1"
    });
    await expect(dispatcher.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 }))
      .resolves.toEqual(success({ claimed: 1, published: 1, rescheduled: 0, deadLettered: 3, failed: 0 }));
  });

});
