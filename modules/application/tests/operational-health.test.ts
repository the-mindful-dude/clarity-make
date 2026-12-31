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
import { createPostgresRuntimeExecutionReconciliationHealthReader, parseOperationalHealthReconciliationThresholds } from "../src/maintenance.js";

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



  it("surfaces legacy ciphertext backlog and treats unclassified secret values as critical", async () => {
    const readers = setup();
    const inventory = {
      vaultRecordCount: 4, vaultLegacyCiphertextCount: 2, vaultPrefixedOpaqueCredentialCount: 1,
      vaultUnclassifiedRecordCount: 1, deploymentSecretCount: 3, deploymentLegacyCiphertextCount: 1,
      deploymentUnclassifiedSecretCount: 1, legacyCiphertextReferenceCount: 3,
      unclassifiedSecretValueCount: 2, coverage: "known_legacy_database_stores_only" as const,
      globalRetirementApproved: false as const
    };
    const readInventory = vi.fn(async () => success(inventory));
    const result = await createOperationalHealthReader({
      ...readers, legacySecretEncryption: { read: readInventory }
    }).read();
    expect(result).toMatchObject({
      ok: true,
      value: {
        status: "degraded",
        legacySecretEncryption: inventory,
        signals: expect.arrayContaining([
          expect.objectContaining({ component: "legacySecretEncryption", code: "LEGACY_SECRET_CIPHERTEXT_REMAINING", observed: 3, severity: "warning" }),
          expect.objectContaining({ component: "legacySecretEncryption", code: "LEGACY_SECRET_VALUES_UNCLASSIFIED", observed: 2, severity: "critical" })
        ])
      }
    });
    expect(readInventory).toHaveBeenCalledOnce();
  });

  it("fails closed when the legacy secret inventory is unavailable", async () => {
    const readers = setup();
    const result = await createOperationalHealthReader({
      ...readers,
      legacySecretEncryption: {
        read: vi.fn(async () => failure({ code: "PRIVATE_DB_ERROR", message: "private db detail", retryable: true }))
      }
    }).read();
    expect(result).toMatchObject({ ok: false, error: { code: "OPERATIONAL_HEALTH_UNAVAILABLE" } });
    expect(JSON.stringify(result)).not.toContain("private db detail");
  });

  it("composes all PostgreSQL health readers, including key rotation and legacy secret inventory, from one persistence adapter", async () => {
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
      if (text.includes('FROM "secrets"')) return success([{
        vault_record_count: "0", vault_legacy_ciphertext_count: "0", vault_versioned_envelope_count: "0",
        vault_prefixed_opaque_credential_count: "0", vault_unclassified_record_count: "0",
        deployment_secret_count: "0", deployment_legacy_ciphertext_count: "0", deployment_versioned_envelope_count: "0",
        deployment_unclassified_secret_count: "0"
      }]);
      if (text.includes('FROM "executions"')) return success([{ active_count: "0", due_count: "0", leased_count: "0", expired_lease_count: "0", retrying_count: "0", max_failure_count: "0", oldest_due_age_ms: "0", cleanup_required_count: "0", cleanup_retrying_count: "0", cleanup_max_failure_count: "0", oldest_cleanup_age_ms: "0" }]);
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
        runtimeExecutionReconciliation: { activeCount: 0, dueCount: 0, leasedCount: 0, expiredLeaseCount: 0, retryingCount: 0, maxFailureCount: 0, oldestDueAgeMs: 0, cleanupRequiredCount: 0, cleanupRetryingCount: 0, cleanupMaxFailureCount: 0, oldestCleanupAgeMs: 0 },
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
    expect(query).toHaveBeenCalledTimes(6);
  });


  it("reports aggregate runtime reconciliation backlog without selecting execution identifiers", async () => {
    const query = vi.fn(async ({ text }: { text: string }) => {
      expect(text).toContain('FROM "executions"');
      expect(text).toContain('"runtime_reconciliation_failure_count"');
      expect(text).toContain('COALESCE("finished_at", "started_at", "created_at")');
      expect(text).not.toContain('"runtime_execution_id",');
      return success([{ active_count: "14", due_count: "8", leased_count: "6", expired_lease_count: "2", retrying_count: "4", max_failure_count: "7", oldest_due_age_ms: "720000", cleanup_required_count: "3", cleanup_retrying_count: "6", cleanup_max_failure_count: "6", oldest_cleanup_age_ms: "900000" }]);
    });
    const reader = createPostgresRuntimeExecutionReconciliationHealthReader({ query } as unknown as PersistencePort);
    await expect(reader.read()).resolves.toEqual(success({ activeCount: 14, dueCount: 8, leasedCount: 6, expiredLeaseCount: 2, retryingCount: 4, maxFailureCount: 7, oldestDueAgeMs: 720000, cleanupRequiredCount: 3, cleanupRetryingCount: 6, cleanupMaxFailureCount: 6, oldestCleanupAgeMs: 900000 }));
    expect(query).toHaveBeenCalledOnce();
  });

  it("parses deployment reconciliation thresholds and rejects malformed or unsafe values", () => {
    expect(parseOperationalHealthReconciliationThresholds({
      OPERATIONAL_HEALTH_RECONCILIATION_DUE_AGE_WARNING_MS: "120000",
      OPERATIONAL_HEALTH_RECONCILIATION_RETRYING_WARNING_COUNT: "0",
      OPERATIONAL_HEALTH_RECONCILIATION_MAX_FAILURE_WARNING_COUNT: "8",
      OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_AGE_WARNING_MS: "240000",
      OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_COUNT_WARNING_COUNT: "2",
      OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_RETRYING_WARNING_COUNT: "3",
      OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_MAX_FAILURE_WARNING_COUNT: "9"
    })).toEqual({ reconciliationDueAgeWarningMs: 120000, reconciliationRetryingWarningCount: 0, reconciliationMaxFailureWarningCount: 8,
      reconciliationCleanupAgeWarningMs: 240000, reconciliationCleanupCountWarningCount: 2, reconciliationCleanupRetryingWarningCount: 3, reconciliationCleanupMaxFailureWarningCount: 9 });
    expect(parseOperationalHealthReconciliationThresholds({})).toEqual({});
    for (const value of ["-1", "1.5", "1e3", " 5", "9007199254740992"]) {
      expect(() => parseOperationalHealthReconciliationThresholds({ OPERATIONAL_HEALTH_RECONCILIATION_RETRYING_WARNING_COUNT: value })).toThrow();
    }
    expect(() => parseOperationalHealthReconciliationThresholds({ OPERATIONAL_HEALTH_RECONCILIATION_DUE_AGE_WARNING_MS: "0" })).toThrow();
  });

  it("adds reconciliation backlog and retry-depth signals to consolidated operational health", async () => {
    const reconciliation = { activeCount: 14, dueCount: 8, leasedCount: 6, expiredLeaseCount: 2, retryingCount: 4, maxFailureCount: 7, oldestDueAgeMs: 720000, cleanupRequiredCount: 3, cleanupRetryingCount: 6, cleanupMaxFailureCount: 6, oldestCleanupAgeMs: 900000 };
    const result = await createOperationalHealthReader({ ...setup(), runtimeExecutionReconciliation: { read: vi.fn(async () => success(reconciliation)) } }).read();
    expect(result).toMatchObject({ ok: true, value: { status: "degraded", runtimeExecutionReconciliation: reconciliation,
      signals: expect.arrayContaining([
        expect.objectContaining({ component: "runtimeExecutionReconciliation", code: "RUNTIME_RECONCILIATION_EXPIRED_LEASES", observed: 2 }),
        expect.objectContaining({ component: "runtimeExecutionReconciliation", code: "RUNTIME_RECONCILIATION_DUE_BACKLOG_AGE", observed: 720000 }),
        expect.objectContaining({ component: "runtimeExecutionReconciliation", code: "RUNTIME_RECONCILIATION_FAILURE_DEPTH", observed: 7, severity: "critical" }),
        expect.objectContaining({ component: "runtimeExecutionReconciliation", code: "RUNTIME_CLEANUP_REQUIRED_BACKLOG", observed: 3 }),
        expect.objectContaining({ component: "runtimeExecutionReconciliation", code: "RUNTIME_CLEANUP_RETRYING_BACKLOG", observed: 6, threshold: 5 }),
        expect.objectContaining({ component: "runtimeExecutionReconciliation", code: "RUNTIME_CLEANUP_BACKLOG_AGE", observed: 900000 }),
        expect.objectContaining({ component: "runtimeExecutionReconciliation", code: "RUNTIME_CLEANUP_FAILURE_DEPTH", observed: 6, severity: "critical" })
      ]) } });
  });

});
