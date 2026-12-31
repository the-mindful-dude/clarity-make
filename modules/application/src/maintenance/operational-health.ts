import { failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";
import {
  createPostgresInvitationDeliveryHealthReaderForApplication,
  createPostgresEventOutboxHealthReaderForApplication,
  createPostgresInvitationDeliveryKeyRotationHealthReader
} from "./invitation-delivery.js";
import { createPostgresEventConsumerRebuildHealthReaderForApplication } from "./projection-rebuild.js";
import { createPostgresLegacySecretEncryptionStorageInventory } from "./legacy-secret-encryption-inventory.js";
import type { LegacySecretEncryptionStorageInventory } from "./legacy-secret-encryption-inventory.js";
import type { InvitationDeliveryKeyRotationHealthReader, InvitationDeliveryKeyRotationHealthSnapshot } from "./invitation-delivery.js";
import { createPostgresRuntimeExecutionReconciliationHealthReader } from "./runtime-execution-reconciliation-health.js";
import type { RuntimeExecutionReconciliationHealthReader, RuntimeExecutionReconciliationHealthSnapshot } from "./runtime-execution-reconciliation-health.js";
import type {
  EventConsumerRebuildHealthReader,
  EventConsumerRebuildHealthSnapshot,
  EventOutboxHealthReader,
  EventOutboxHealthSnapshot,
  InvitationDeliveryHealthReader,
  InvitationDeliveryHealthSnapshot
} from "@repo/core/server";

export interface OperationalHealthThresholds {
  readonly pendingAgeWarningMs: number;
  readonly processingAgeWarningMs: number;
  readonly rebuildAgeWarningMs: number;
  readonly rotationBacklogWarningCount: number;
  readonly leasedHistoricalWarningCount: number;
  readonly legacyCiphertextWarningCount: number;
  readonly reconciliationDueAgeWarningMs: number;
  readonly reconciliationRetryingWarningCount: number;
  readonly reconciliationMaxFailureWarningCount: number;
  readonly reconciliationCleanupAgeWarningMs: number;
  readonly reconciliationCleanupCountWarningCount: number;
  readonly reconciliationCleanupRetryingWarningCount: number;
  readonly reconciliationCleanupMaxFailureWarningCount: number;
}

export interface OperationalHealthSignal {
  readonly component: "eventOutbox" | "invitationDelivery" | "projectionRebuild" | "invitationDeliveryKeyRotation" | "legacySecretEncryption" | "runtimeExecutionReconciliation";
  readonly code: string;
  readonly severity: "warning" | "critical";
  readonly observed: number;
  readonly threshold: number;
}

export interface OperationalHealthSnapshot {
  readonly status: "healthy" | "degraded";
  readonly sampledAt: string;
  readonly eventOutbox: EventOutboxHealthSnapshot;
  readonly invitationDelivery: InvitationDeliveryHealthSnapshot;
  readonly projectionRebuild: EventConsumerRebuildHealthSnapshot;
  readonly invitationDeliveryKeyRotation?: InvitationDeliveryKeyRotationHealthSnapshot;
  readonly legacySecretEncryption?: LegacySecretEncryptionStorageInventory;
  readonly runtimeExecutionReconciliation?: RuntimeExecutionReconciliationHealthSnapshot;
  readonly signals: readonly OperationalHealthSignal[];
}

export interface OperationalHealthReader {
  read(): Promise<Result<OperationalHealthSnapshot>>;
}

export interface OperationalHealthReaderOptions {
  readonly eventOutbox: EventOutboxHealthReader;
  readonly invitationDelivery: InvitationDeliveryHealthReader;
  readonly projectionRebuild: EventConsumerRebuildHealthReader;
  readonly invitationDeliveryKeyRotation?: InvitationDeliveryKeyRotationHealthReader;
  readonly legacySecretEncryption?: { read(): Promise<Result<LegacySecretEncryptionStorageInventory>> };
  readonly runtimeExecutionReconciliation?: RuntimeExecutionReconciliationHealthReader;
  readonly thresholds?: Partial<OperationalHealthThresholds>;
  readonly clock?: () => Date;
}

const DEFAULT_THRESHOLDS: OperationalHealthThresholds = {
  pendingAgeWarningMs: 5 * 60_000,
  processingAgeWarningMs: 2 * 60_000,
  rebuildAgeWarningMs: 15 * 60_000,
  rotationBacklogWarningCount: 100,
  leasedHistoricalWarningCount: 0,
  legacyCiphertextWarningCount: 0,
  reconciliationDueAgeWarningMs: 300_000,
  reconciliationRetryingWarningCount: 10,
  reconciliationMaxFailureWarningCount: 5,
  reconciliationCleanupAgeWarningMs: 300_000,
  reconciliationCleanupCountWarningCount: 0,
  reconciliationCleanupRetryingWarningCount: 5,
  reconciliationCleanupMaxFailureWarningCount: 5
};


const RECONCILIATION_THRESHOLD_ENV: Readonly<Record<string, keyof Pick<OperationalHealthThresholds,
  "reconciliationDueAgeWarningMs" | "reconciliationRetryingWarningCount" | "reconciliationMaxFailureWarningCount" | "reconciliationCleanupAgeWarningMs" | "reconciliationCleanupCountWarningCount" | "reconciliationCleanupRetryingWarningCount" | "reconciliationCleanupMaxFailureWarningCount">>> = {
  OPERATIONAL_HEALTH_RECONCILIATION_DUE_AGE_WARNING_MS: "reconciliationDueAgeWarningMs",
  OPERATIONAL_HEALTH_RECONCILIATION_RETRYING_WARNING_COUNT: "reconciliationRetryingWarningCount",
  OPERATIONAL_HEALTH_RECONCILIATION_MAX_FAILURE_WARNING_COUNT: "reconciliationMaxFailureWarningCount",
  OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_AGE_WARNING_MS: "reconciliationCleanupAgeWarningMs",
  OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_COUNT_WARNING_COUNT: "reconciliationCleanupCountWarningCount",
  OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_RETRYING_WARNING_COUNT: "reconciliationCleanupRetryingWarningCount",
  OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_MAX_FAILURE_WARNING_COUNT: "reconciliationCleanupMaxFailureWarningCount"
};

/** Parse deployment overrides strictly; malformed values must not silently disable alert thresholds. */
export function parseOperationalHealthReconciliationThresholds(
  environment: Readonly<Record<string, string | undefined>>
): Partial<Pick<OperationalHealthThresholds, "reconciliationDueAgeWarningMs" | "reconciliationRetryingWarningCount" | "reconciliationMaxFailureWarningCount" | "reconciliationCleanupAgeWarningMs" | "reconciliationCleanupCountWarningCount" | "reconciliationCleanupRetryingWarningCount" | "reconciliationCleanupMaxFailureWarningCount">> {
  type ThresholdOverrides = Partial<Pick<OperationalHealthThresholds,
    "reconciliationDueAgeWarningMs" | "reconciliationRetryingWarningCount" | "reconciliationMaxFailureWarningCount" | "reconciliationCleanupAgeWarningMs" | "reconciliationCleanupCountWarningCount" | "reconciliationCleanupRetryingWarningCount" | "reconciliationCleanupMaxFailureWarningCount">>;
  const parsed: { -readonly [Key in keyof ThresholdOverrides]?: ThresholdOverrides[Key] } = {};
  for (const [name, field] of Object.entries(RECONCILIATION_THRESHOLD_ENV)) {
    const raw = environment[name];
    if (raw === undefined || raw === "") continue;
    if (!/^(0|[1-9]\d*)$/.test(raw)) throw new Error(`${name} must be a non-negative integer.`);
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || (field === "reconciliationDueAgeWarningMs" && value === 0)) {
      throw new Error(`${name} is outside its supported range.`);
    }
    parsed[field] = value;
  }
  return parsed;
}
const HEALTH_UNAVAILABLE = {
  code: "OPERATIONAL_HEALTH_UNAVAILABLE",
  message: "Operational health could not be read from every worker subsystem.",
  retryable: true
} as const;

function validThresholds(value: OperationalHealthThresholds): boolean {
  return Number.isSafeInteger(value.pendingAgeWarningMs) && value.pendingAgeWarningMs > 0 &&
    Number.isSafeInteger(value.processingAgeWarningMs) && value.processingAgeWarningMs > 0 &&
    Number.isSafeInteger(value.rebuildAgeWarningMs) && value.rebuildAgeWarningMs > 0 &&
    Number.isSafeInteger(value.rotationBacklogWarningCount) && value.rotationBacklogWarningCount >= 0 &&
    Number.isSafeInteger(value.leasedHistoricalWarningCount) && value.leasedHistoricalWarningCount >= 0 &&
    Number.isSafeInteger(value.legacyCiphertextWarningCount) && value.legacyCiphertextWarningCount >= 0 &&
    Number.isSafeInteger(value.reconciliationDueAgeWarningMs) && value.reconciliationDueAgeWarningMs > 0 &&
    Number.isSafeInteger(value.reconciliationRetryingWarningCount) && value.reconciliationRetryingWarningCount >= 0 &&
    Number.isSafeInteger(value.reconciliationMaxFailureWarningCount) && value.reconciliationMaxFailureWarningCount >= 0 &&
    Number.isSafeInteger(value.reconciliationCleanupAgeWarningMs) && value.reconciliationCleanupAgeWarningMs > 0 &&
    Number.isSafeInteger(value.reconciliationCleanupCountWarningCount) && value.reconciliationCleanupCountWarningCount >= 0 &&
    Number.isSafeInteger(value.reconciliationCleanupRetryingWarningCount) && value.reconciliationCleanupRetryingWarningCount >= 0 &&
    Number.isSafeInteger(value.reconciliationCleanupMaxFailureWarningCount) && value.reconciliationCleanupMaxFailureWarningCount >= 0;
}

/**
 * Combines existing aggregate-only subsystem readers. It never queries domain
 * tables directly and never exposes tenant IDs, event payloads, invitation
 * credentials, consumer IDs, replay cursors or lease tokens.
 */
export function createOperationalHealthReader(options: OperationalHealthReaderOptions): OperationalHealthReader {
  const thresholds = { ...DEFAULT_THRESHOLDS, ...options.thresholds };
  const clock = options.clock ?? (() => new Date());

  return {
    async read(): Promise<Result<OperationalHealthSnapshot>> {
      if (!validThresholds(thresholds)) return failure(HEALTH_UNAVAILABLE);

      try {
        const [outbox, invitations, rebuild, rotation, legacySecrets, reconciliation] = await Promise.all([
          options.eventOutbox.read(),
          options.invitationDelivery.read(),
          options.projectionRebuild.read(),
          options.invitationDeliveryKeyRotation?.read(),
          options.legacySecretEncryption?.read(), options.runtimeExecutionReconciliation?.read()
        ]);
        if (!outbox.ok || !invitations.ok || !rebuild.ok || (rotation && !rotation.ok) || (legacySecrets && !legacySecrets.ok) || (reconciliation && !reconciliation.ok)) return failure(HEALTH_UNAVAILABLE);

        const signals: OperationalHealthSignal[] = [];
        const add = (
          component: OperationalHealthSignal["component"],
          code: string,
          observed: number,
          threshold: number,
          severity: OperationalHealthSignal["severity"] = "warning"
        ) => {
          if (observed > threshold) signals.push({ component, code, observed, threshold, severity });
        };

        add("eventOutbox", "OUTBOX_PENDING_BACKLOG_AGE", outbox.value.oldestPendingAgeMs, thresholds.pendingAgeWarningMs);
        add("eventOutbox", "OUTBOX_PROCESSING_AGE", outbox.value.oldestProcessingAgeMs, thresholds.processingAgeWarningMs);
        add("eventOutbox", "OUTBOX_EXPIRED_LEASES", outbox.value.expiredLeaseCount, 0);
        add("eventOutbox", "OUTBOX_RETRY_EXHAUSTED", outbox.value.retryExhaustedCount, 0, "critical");
        add("eventOutbox", "OUTBOX_FAILED_RECORDS", outbox.value.failedCount, 0);

        add("invitationDelivery", "INVITATION_PENDING_BACKLOG_AGE", invitations.value.oldestPendingAgeMs, thresholds.pendingAgeWarningMs);
        add("invitationDelivery", "INVITATION_LEASED_AGE", invitations.value.oldestLeasedIntentAgeMs, thresholds.processingAgeWarningMs);
        add("invitationDelivery", "INVITATION_EXPIRED_LEASES", invitations.value.expiredLeaseCount, 0);
        add("invitationDelivery", "INVITATION_RETRY_EXHAUSTED", invitations.value.retryExhaustedCount, 0, "critical");
        add("invitationDelivery", "INVITATION_FAILED_RECORDS", invitations.value.failedCount, 0);

        add("projectionRebuild", "PROJECTION_REBUILD_AGE", rebuild.value.oldestRunningAgeMs, thresholds.rebuildAgeWarningMs);
        add("projectionRebuild", "PROJECTION_REBUILD_EXPIRED_LEASES", rebuild.value.expiredLeaseCount, 0);
        add("projectionRebuild", "PROJECTION_REBUILD_FAILURES", rebuild.value.failedCount, 0, "critical");

        if (legacySecrets?.ok) {
          add("legacySecretEncryption", "LEGACY_SECRET_CIPHERTEXT_REMAINING",
            legacySecrets.value.legacyCiphertextReferenceCount, thresholds.legacyCiphertextWarningCount);
          add("legacySecretEncryption", "LEGACY_SECRET_VALUES_UNCLASSIFIED",
            legacySecrets.value.unclassifiedSecretValueCount, 0, "critical");
        }

        if (rotation?.ok) {
          add("invitationDeliveryKeyRotation", "INVITATION_KEY_ROTATION_BACKLOG",
            rotation.value.pendingRotationCount, thresholds.rotationBacklogWarningCount);
          add("invitationDeliveryKeyRotation", "INVITATION_KEY_ROTATION_OLDEST_PENDING_AGE",
            rotation.value.oldestPendingRotationAgeMs, thresholds.pendingAgeWarningMs);
          add("invitationDeliveryKeyRotation", "INVITATION_KEY_ROTATION_LEASED_HISTORICAL_KEYS",
            rotation.value.leasedHistoricalCount, thresholds.leasedHistoricalWarningCount);
          add("invitationDeliveryKeyRotation", "INVITATION_KEY_ROTATION_UNKNOWN_ENVELOPES",
            rotation.value.unknownEnvelopeCount, 0, "critical");
        }

        if (reconciliation?.ok) {
          add("runtimeExecutionReconciliation", "RUNTIME_RECONCILIATION_EXPIRED_LEASES", reconciliation.value.expiredLeaseCount, 0);
          add("runtimeExecutionReconciliation", "RUNTIME_RECONCILIATION_DUE_BACKLOG_AGE", reconciliation.value.oldestDueAgeMs, thresholds.reconciliationDueAgeWarningMs);
          add("runtimeExecutionReconciliation", "RUNTIME_RECONCILIATION_RETRYING_BACKLOG", reconciliation.value.retryingCount, thresholds.reconciliationRetryingWarningCount);
          add("runtimeExecutionReconciliation", "RUNTIME_RECONCILIATION_FAILURE_DEPTH", reconciliation.value.maxFailureCount, thresholds.reconciliationMaxFailureWarningCount, "critical");
          add("runtimeExecutionReconciliation", "RUNTIME_CLEANUP_REQUIRED_BACKLOG", reconciliation.value.cleanupRequiredCount, thresholds.reconciliationCleanupCountWarningCount);
          add("runtimeExecutionReconciliation", "RUNTIME_CLEANUP_RETRYING_BACKLOG", reconciliation.value.cleanupRetryingCount, thresholds.reconciliationCleanupRetryingWarningCount);
          add("runtimeExecutionReconciliation", "RUNTIME_CLEANUP_BACKLOG_AGE", reconciliation.value.oldestCleanupAgeMs, thresholds.reconciliationCleanupAgeWarningMs);
          add("runtimeExecutionReconciliation", "RUNTIME_CLEANUP_FAILURE_DEPTH", reconciliation.value.cleanupMaxFailureCount, thresholds.reconciliationCleanupMaxFailureWarningCount, "critical");
        }
        const sampledAt = clock();
        if (!Number.isFinite(sampledAt.getTime())) return failure(HEALTH_UNAVAILABLE);

        return success({
          status: signals.length === 0 ? "healthy" : "degraded",
          sampledAt: sampledAt.toISOString(),
          eventOutbox: outbox.value,
          invitationDelivery: invitations.value,
          projectionRebuild: rebuild.value,
          ...(rotation?.ok ? { invitationDeliveryKeyRotation: rotation.value } : {}),
          ...(legacySecrets?.ok ? { legacySecretEncryption: legacySecrets.value } : {}),
          ...(reconciliation?.ok ? { runtimeExecutionReconciliation: reconciliation.value } : {}),
          signals
        });
      } catch {
        return failure(HEALTH_UNAVAILABLE);
      }
    }
  };
}


/**
 * Composes the complete PostgreSQL-backed operational health view from one
 * persistence boundary. Supplying the active encryption key ID enables
 * rotation/retirement signals in the same snapshot as queue and rebuild health.
 */
export function createPostgresOperationalHealthReaderForApplication(input: {
  readonly persistence: PersistencePort;
  readonly activeEncryptionKeyId: string;
  readonly thresholds?: Partial<OperationalHealthThresholds>;
  readonly clock?: () => Date;
}): OperationalHealthReader {
  return createOperationalHealthReader({
    eventOutbox: createPostgresEventOutboxHealthReaderForApplication({ persistence: input.persistence }),
    invitationDelivery: createPostgresInvitationDeliveryHealthReaderForApplication({ persistence: input.persistence }),
    projectionRebuild: createPostgresEventConsumerRebuildHealthReaderForApplication({ persistence: input.persistence }),
    legacySecretEncryption: createPostgresLegacySecretEncryptionStorageInventory(input.persistence),
    runtimeExecutionReconciliation: createPostgresRuntimeExecutionReconciliationHealthReader(input.persistence),
    invitationDeliveryKeyRotation: createPostgresInvitationDeliveryKeyRotationHealthReader({
      persistence: input.persistence,
      activeKeyId: input.activeEncryptionKeyId
    }),
    ...(input.thresholds ? { thresholds: input.thresholds } : {}),
    ...(input.clock ? { clock: input.clock } : {})
  });
}
