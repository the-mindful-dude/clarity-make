import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import type {
  EventConsumerRebuildHealthReader,
  EventConsumerRebuildHealthSnapshot,
  EventOutboxHealthReader,
  EventOutboxHealthSnapshot,
  InvitationDeliveryHealthReader,
  InvitationDeliveryHealthSnapshot
} from "@repo/core/server";
import { createOperationalHealthReader, createPostgresOperationalHealthReaderForApplication } from "../src/maintenance.js";
import type { InvitationDeliveryKeyRotationHealthSnapshot } from "../src/maintenance.js";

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

  it("integrates rotation backlog and leased historical keys into the consolidated snapshot", async () => {
    const readers = setup();
    const rotation: InvitationDeliveryKeyRotationHealthSnapshot = {
      pendingRotationCount: 125,
      leasedHistoricalCount: 2,
      historicalKeyCount: 3,
      oldestPendingRotationAgeMs: 400_000,
      unknownEnvelopeCount: 1
    };
    const readRotation = vi.fn(async () => success(rotation));
    const result = await createOperationalHealthReader({
      ...readers,
      invitationDeliveryKeyRotation: { read: readRotation },
      thresholds: { rotationBacklogWarningCount: 100, leasedHistoricalWarningCount: 0 },
      clock: () => new Date("2026-12-27T12:00:00.000Z")
    }).read();

    expect(result).toMatchObject({
      ok: true,
      value: {
        status: "degraded",
        invitationDeliveryKeyRotation: rotation,
        signals: expect.arrayContaining([
          expect.objectContaining({ component: "invitationDeliveryKeyRotation", code: "INVITATION_KEY_ROTATION_BACKLOG", observed: 125, threshold: 100, severity: "warning" }),
          expect.objectContaining({ component: "invitationDeliveryKeyRotation", code: "INVITATION_KEY_ROTATION_OLDEST_PENDING_AGE", observed: 400_000, threshold: 300_000, severity: "warning" }),
          expect.objectContaining({ component: "invitationDeliveryKeyRotation", code: "INVITATION_KEY_ROTATION_LEASED_HISTORICAL_KEYS", observed: 2, threshold: 0, severity: "warning" }),
          expect.objectContaining({ component: "invitationDeliveryKeyRotation", code: "INVITATION_KEY_ROTATION_UNKNOWN_ENVELOPES", observed: 1, threshold: 0, severity: "critical" })
        ])
      }
    });
    expect(readRotation).toHaveBeenCalledOnce();
  });

  it("fails closed when configured key-rotation health is unavailable", async () => {
    const readers = setup();
    const result = await createOperationalHealthReader({
      ...readers,
      invitationDeliveryKeyRotation: {
        read: vi.fn(async () => failure({ code: "INVITATION_DELIVERY_ROTATION_HEALTH_UNAVAILABLE", message: "private database detail", retryable: true }))
      }
    }).read();
    expect(result).toMatchObject({ ok: false, error: { code: "OPERATIONAL_HEALTH_UNAVAILABLE" } });
    expect(JSON.stringify(result)).not.toContain("private database detail");
  });

  it("rejects invalid key-rotation thresholds", async () => {
    const readers = setup();
    await expect(createOperationalHealthReader({
      ...readers,
      thresholds: { rotationBacklogWarningCount: -1 }
    }).read()).resolves.toMatchObject({ ok: false, error: { code: "OPERATIONAL_HEALTH_UNAVAILABLE" } });
  });


  it("composes all PostgreSQL health readers, including key rotation, from one persistence adapter", async () => {
    const query = vi.fn(async ({ text, values }: { text: string; values?: readonly unknown[] }) => {
      if (text.includes("pending_rotation_count")) expect(values).toEqual(["active-key"]);
      if (text.includes('FROM "event_outbox"')) return success([{
        pending_count: "0", processing_count: "0", published_count: "0", failed_count: "0",
        ready_pending_count: "0", expired_lease_count: "0", retry_exhausted_count: "0",
        oldest_pending_age_ms: "0", oldest_processing_age_ms: "0", oldest_failed_age_ms: "0"
      }]);
      if (text.includes('FROM "event_consumer_rebuilds"')) return success([{
        running_count: "0", completed_count: "0", failed_count: "0", expired_lease_count: "0",
        oldest_running_age_ms: "0", oldest_failed_age_ms: "0", batches_processed: "0", events_processed: "0"
      }]);
      if (text.includes("pending_rotation_count")) return success([{
        pending_rotation_count: "0", leased_historical_count: "0", historical_key_count: "0",
        oldest_pending_rotation_age_ms: "0", unknown_envelope_count: "0"
      }]);
      if (text.includes('FROM "invitation_delivery_intents"')) return success([{
        pending_count: "0", leased_count: "0", delivered_count: "0", failed_count: "0",
        cancelled_count: "0", expired_count: "0", oldest_pending_age_ms: "0", oldest_leased_age_ms: "0",
        ready_pending_count: "0", expired_lease_count: "0", retry_exhausted_count: "0", oldest_failed_age_ms: "0"
      }]);
      throw new Error("Unexpected health query.");
    });
    const reader = createPostgresOperationalHealthReaderForApplication({
      persistence: { query } as unknown as PersistencePort,
      activeEncryptionKeyId: "active-key",
      clock: () => new Date("2026-12-27T12:00:00.000Z")
    });
    const result = await reader.read();

    expect(result).toMatchObject({
      ok: true,
      value: {
        status: "healthy",
        invitationDeliveryKeyRotation: {
          pendingRotationCount: 0,
          leasedHistoricalCount: 0,
          historicalKeyCount: 0,
          oldestPendingRotationAgeMs: 0,
          unknownEnvelopeCount: 0
        },
        signals: []
      }
    });
    expect(query).toHaveBeenCalledTimes(4);
  });

});
