import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type {
  EventConsumerRebuildHealthReader,
  EventConsumerRebuildHealthSnapshot,
  EventOutboxHealthReader,
  EventOutboxHealthSnapshot,
  InvitationDeliveryHealthReader,
  InvitationDeliveryHealthSnapshot
} from "@repo/core/server";
import { createOperationalHealthReader } from "../src/maintenance.js";

const outbox: EventOutboxHealthSnapshot = {
  pendingCount: 0, processingCount: 0, publishedCount: 10, failedCount: 0,
  readyPendingCount: 0, expiredLeaseCount: 0, retryExhaustedCount: 0,
  oldestPendingAgeMs: 0, oldestProcessingAgeMs: 0, oldestFailedAgeMs: 0
};
const invitations: InvitationDeliveryHealthSnapshot = {
  pendingCount: 0, leasedCount: 0, deliveredCount: 5, failedCount: 0,
  cancelledCount: 0, expiredCount: 0, oldestPendingAgeMs: 0,
  oldestLeasedIntentAgeMs: 0, readyPendingCount: 0, expiredLeaseCount: 0,
  retryExhaustedCount: 0, oldestFailedAgeMs: 0
};
const rebuild: EventConsumerRebuildHealthSnapshot = {
  runningCount: 0, completedCount: 2, failedCount: 0, expiredLeaseCount: 0,
  oldestRunningAgeMs: 0, oldestFailedAgeMs: 0, batchesProcessed: 4, eventsProcessed: 120
};

function setup(overrides: {
  readonly outbox?: EventOutboxHealthSnapshot;
  readonly invitations?: InvitationDeliveryHealthSnapshot;
  readonly rebuild?: EventConsumerRebuildHealthSnapshot;
  readonly fail?: "outbox" | "invitations" | "rebuild";
} = {}) {
  const eventOutbox: EventOutboxHealthReader = {
    read: vi.fn(async () => overrides.fail === "outbox"
      ? failure({ code: "DB_DOWN", message: "private adapter detail", retryable: true })
      : success(overrides.outbox ?? outbox))
  };
  const invitationDelivery: InvitationDeliveryHealthReader = {
    read: vi.fn(async () => overrides.fail === "invitations"
      ? failure({ code: "DB_DOWN", message: "private adapter detail", retryable: true })
      : success(overrides.invitations ?? invitations))
  };
  const projectionRebuild: EventConsumerRebuildHealthReader = {
    read: vi.fn(async () => overrides.fail === "rebuild"
      ? failure({ code: "DB_DOWN", message: "private adapter detail", retryable: true })
      : success(overrides.rebuild ?? rebuild))
  };
  return { eventOutbox, invitationDelivery, projectionRebuild };
}

describe("consolidated operational health", () => {
  it("returns a healthy timestamped snapshot when all worker subsystems are clear", async () => {
    const readers = setup();
    const reader = createOperationalHealthReader({
      ...readers,
      clock: () => new Date("2026-12-23T12:00:00.000Z")
    });
    await expect(reader.read()).resolves.toEqual(success({
      status: "healthy",
      sampledAt: "2026-12-23T12:00:00.000Z",
      eventOutbox: outbox,
      invitationDelivery: invitations,
      projectionRebuild: rebuild,
      signals: []
    }));
    expect(readers.eventOutbox.read).toHaveBeenCalledOnce();
    expect(readers.invitationDelivery.read).toHaveBeenCalledOnce();
    expect(readers.projectionRebuild.read).toHaveBeenCalledOnce();
  });

  it("surfaces stale queues, expired leases and terminal failures with subsystem identity", async () => {
    const readers = setup({
      outbox: { ...outbox, oldestPendingAgeMs: 400_000, expiredLeaseCount: 1, retryExhaustedCount: 2, failedCount: 2 },
      invitations: { ...invitations, oldestLeasedIntentAgeMs: 180_000, expiredLeaseCount: 1 },
      rebuild: { ...rebuild, oldestRunningAgeMs: 1_000_000, failedCount: 1 }
    });
    const result = await createOperationalHealthReader({ ...readers }).read();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status).toBe("degraded");
    expect(result.value.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ component: "eventOutbox", code: "OUTBOX_PENDING_BACKLOG_AGE" }),
      expect.objectContaining({ component: "eventOutbox", code: "OUTBOX_RETRY_EXHAUSTED", severity: "critical" }),
      expect.objectContaining({ component: "invitationDelivery", code: "INVITATION_EXPIRED_LEASES" }),
      expect.objectContaining({ component: "projectionRebuild", code: "PROJECTION_REBUILD_FAILURES", severity: "critical" })
    ]));
  });

  it.each(["outbox", "invitations", "rebuild"] as const)(
    "fails closed when the %s health source is unavailable without leaking adapter errors",
    async fail => {
      const reader = createOperationalHealthReader({ ...setup({ fail }) });
      await expect(reader.read()).resolves.toEqual(failure({
        code: "OPERATIONAL_HEALTH_UNAVAILABLE",
        message: "Operational health could not be read from every worker subsystem.",
        retryable: true
      }));
    }
  );

  it("rejects invalid thresholds and invalid sample clocks", async () => {
    const readers = setup();
    await expect(createOperationalHealthReader({
      ...readers, thresholds: { pendingAgeWarningMs: -1 }
    }).read()).resolves.toMatchObject({ ok: false, error: { code: "OPERATIONAL_HEALTH_UNAVAILABLE" } });
    await expect(createOperationalHealthReader({
      ...readers, clock: () => new Date(Number.NaN)
    }).read()).resolves.toMatchObject({ ok: false, error: { code: "OPERATIONAL_HEALTH_UNAVAILABLE" } });
  });
});
