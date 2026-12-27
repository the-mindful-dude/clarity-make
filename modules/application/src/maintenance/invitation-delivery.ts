import type { PersistencePort, SecretEncryptionPort, InvitationDeliveryTransportPort } from "@repo/core/client";
import { createPostgresInvitationDeliveryIntentRepository, createPostgresInvitationDeliveryHealthReader, createInvitationDeliveryDispatcher, createPostgresEventOutboxHealthReader } from "@repo/core/server";
import type { InvitationDeliveryDispatcher, InvitationDeliveryDispatcherOptions, InvitationDeliveryHealthReader } from "@repo/core/server";
import { createWorkerSupervisor } from "./worker-supervisor.js";
import type { WorkerSupervisor, WorkerSupervisorOptions } from "./worker-supervisor.js";

import { failure, success } from "@repo/core/client";
import type { Result, SecretCiphertextEnvelope } from "@repo/core/client";

interface RotationCandidate extends Record<string, unknown> {
  id: string;
  tenant_id: string;
  resource_type: "organization" | "workspace";
  resource_id: string;
  expires_at: Date | string;
  encrypted_payload: unknown;
}

const INVALID_ROTATION_LIMIT = {
  code: "INVALID_INVITATION_DELIVERY_KEY_ROTATION",
  message: "The invitation delivery key-rotation batch limit is outside the supported range.",
  retryable: false
} as const;
const INVALID_ROTATION_ROW = {
  code: "INVITATION_DELIVERY_ROTATION_ROW_INVALID",
  message: "A persisted invitation delivery record could not be decoded for key rotation.",
  retryable: false
} as const;

/**
 * Rewraps a bounded batch of pending invitation payloads under the active
 * encryption key. Leased rows are deliberately excluded: a worker may already
 * hold their previous envelope in memory, so historical keys must remain
 * available until those leases finish or expire.
 *
 * The row locks, ciphertext updates and scan-progress timestamps share one
 * transaction. A malformed row or cryptographic failure aborts before writes.
 * Already-current rows advance their scan timestamp to avoid batch starvation.
 */
export async function rotatePostgresInvitationDeliveryKeys(input: {
  readonly persistence: PersistencePort;
  readonly encryption: SecretEncryptionPort;
  readonly limit?: number;
}): Promise<Result<{ readonly scanned: number; readonly rewrapped: number; readonly unchanged: number }>> {
  const limit = input.limit ?? 50;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    return failure(INVALID_ROTATION_LIMIT);
  }

  const transaction = await input.persistence.transaction(async session => {
    const rows = await session.query<RotationCandidate>({
      text: `SELECT "id", "tenant_id", "resource_type", "resource_id", "expires_at", "encrypted_payload"
        FROM "invitation_delivery_intents"
        WHERE "status" = 'pending'
          AND "expires_at" > clock_timestamp()
        ORDER BY "updated_at" ASC, "created_at" ASC, "id" ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED`,
      values: [limit]
    });

    const updates: Array<{ id: string; envelope: SecretCiphertextEnvelope }> = [];
    const unchangedIds: string[] = [];
    let unchanged = 0;
    for (const row of rows) {
      let envelope: unknown = row.encrypted_payload;
      if (typeof envelope === "string") {
        try { envelope = JSON.parse(envelope); } catch { return failure(INVALID_ROTATION_ROW); }
      }
      const expiry = row.expires_at instanceof Date ? row.expires_at : new Date(row.expires_at);
      if (
        typeof row.id !== "string" ||
        typeof row.tenant_id !== "string" ||
        (row.resource_type !== "organization" && row.resource_type !== "workspace") ||
        typeof row.resource_id !== "string" ||
        !Number.isFinite(expiry.getTime()) ||
        !envelope || typeof envelope !== "object" ||
        (envelope as Record<string, unknown>).formatVersion !== 1 ||
        typeof (envelope as Record<string, unknown>).keyId !== "string" ||
        typeof (envelope as Record<string, unknown>).algorithm !== "string" ||
        typeof (envelope as Record<string, unknown>).nonce !== "string" ||
        typeof (envelope as Record<string, unknown>).authenticationTag !== "string" ||
        typeof (envelope as Record<string, unknown>).ciphertext !== "string"
      ) return failure(INVALID_ROTATION_ROW);

      const current = envelope as SecretCiphertextEnvelope;
      const rewrapped = await input.encryption.rewrap({
        envelope: current,
        context: {
          purpose: "invitation-delivery",
          tenantId: row.tenant_id,
          resourceType: row.resource_type === "organization"
            ? "organization-invitation"
            : "workspace-invitation",
          resourceId: row.resource_id,
          expiresAt: expiry.toISOString()
        }
      });
      if (!rewrapped.ok) return failure(rewrapped.error);
      if (rewrapped.value.keyId === current.keyId) {
        unchanged += 1;
        unchangedIds.push(row.id);
      } else {
        updates.push({ id: row.id, envelope: rewrapped.value });
      }
    }

    for (const update of updates) {
      await session.query({
        text: `UPDATE "invitation_delivery_intents"
          SET "encrypted_payload" = $2::jsonb, "updated_at" = clock_timestamp()
          WHERE "id" = $1 AND "status" = 'pending'`,
        values: [update.id, JSON.stringify(update.envelope)]
      });
    }
    // Advance unchanged rows through the ordered scan so a large queue of
    // already-current ciphertext cannot permanently starve older-key rows.
    for (const id of unchangedIds) {
      await session.query({
        text: `UPDATE "invitation_delivery_intents"
          SET "updated_at" = clock_timestamp()
          WHERE "id" = $1 AND "status" = 'pending'`,
        values: [id]
      });
    }
    return success({ scanned: rows.length, rewrapped: updates.length, unchanged });
  });

  if (!transaction.ok) return transaction;
  return transaction.value;
}

/** Creates an explicitly invoked worker; scheduling and transport credentials remain deployment-owned. */
export function createPostgresInvitationDeliveryWorker(input: {
  readonly persistence: PersistencePort;
  readonly encryption: SecretEncryptionPort;
  readonly transport: InvitationDeliveryTransportPort;
  readonly options?: Omit<InvitationDeliveryDispatcherOptions, "repository" | "encryption" | "transport">;
}): InvitationDeliveryDispatcher {
  return createInvitationDeliveryDispatcher({
    repository: createPostgresInvitationDeliveryIntentRepository(input.persistence),
    encryption: input.encryption, transport: input.transport, ...input.options
  });
}

/** Supervises bounded invitation delivery batches without overlapping provider sends. */
export function createInvitationDeliveryWorkerSupervisor(worker: InvitationDeliveryDispatcher, batch: { readonly limit?: number } | undefined, options: WorkerSupervisorOptions): WorkerSupervisor {
  return createWorkerSupervisor(() => worker.run(batch), options);
}

export function createPostgresInvitationDeliveryHealthReaderForApplication(input: { readonly persistence: PersistencePort }): InvitationDeliveryHealthReader {
  return createPostgresInvitationDeliveryHealthReader(input.persistence);
}
/** Creates an aggregate-only event-outbox health reader for trusted server maintenance. */
export function createPostgresEventOutboxHealthReaderForApplication(input: { readonly persistence: PersistencePort }): import("@repo/core/server").EventOutboxHealthReader {
  return createPostgresEventOutboxHealthReader(input.persistence);
}


interface RotationHealthRow extends Record<string, unknown> {
  pending_rotation_count: unknown;
  leased_historical_count: unknown;
  historical_key_count: unknown;
  oldest_pending_rotation_age_ms: unknown;
  unknown_envelope_count: unknown;
}

export interface InvitationDeliveryKeyRotationHealthSnapshot {
  readonly pendingRotationCount: number;
  readonly leasedHistoricalCount: number;
  readonly historicalKeyCount: number;
  readonly oldestPendingRotationAgeMs: number;
  /** Live pending/leased rows whose envelope has no safely readable key ID. */
  readonly unknownEnvelopeCount: number;
}

export interface InvitationDeliveryKeyRotationHealthReader {
  read(): Promise<Result<InvitationDeliveryKeyRotationHealthSnapshot>>;
}

const ROTATION_HEALTH_UNAVAILABLE = {
  code: "INVITATION_DELIVERY_ROTATION_HEALTH_UNAVAILABLE",
  message: "Invitation delivery key-rotation health could not be read.",
  retryable: true
} as const;

function nonNegativeCount(value: unknown): number | undefined {
  const parsed = typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

/**
 * Reports only aggregate pending ciphertext still using a non-active key.
 * Key identifiers, tenant scope, ciphertext and plaintext never leave SQL.
 */
export function createPostgresInvitationDeliveryKeyRotationHealthReader(input: {
  readonly persistence: PersistencePort;
  readonly activeKeyId: string;
}): InvitationDeliveryKeyRotationHealthReader {
  return {
    async read() {
      if (!input.activeKeyId || input.activeKeyId.length > 128) return failure(ROTATION_HEALTH_UNAVAILABLE);
      try {
        const result = await input.persistence.query<RotationHealthRow>({
          text: `WITH "intents" AS (
            SELECT "status", "expires_at", "created_at",
              CASE
                WHEN jsonb_typeof("encrypted_payload") = 'object'
                  THEN "encrypted_payload" ->> 'keyId'
                WHEN jsonb_typeof("encrypted_payload") = 'string'
                  AND pg_input_is_valid("encrypted_payload" #>> '{}', 'jsonb')
                  THEN (("encrypted_payload" #>> '{}')::jsonb) ->> 'keyId'
                ELSE NULL
              END AS "key_id"
            FROM "invitation_delivery_intents"
          )
          SELECT
            CAST(COUNT(*) FILTER (WHERE "status" = 'pending' AND "expires_at" > clock_timestamp() AND "key_id" IS DISTINCT FROM $1) AS text) AS "pending_rotation_count",
            CAST(COUNT(*) FILTER (WHERE "status" = 'leased' AND "expires_at" > clock_timestamp() AND "key_id" IS DISTINCT FROM $1) AS text) AS "leased_historical_count",
            CAST(COUNT(DISTINCT "key_id") FILTER (WHERE "status" IN ('pending', 'leased') AND "expires_at" > clock_timestamp() AND "key_id" IS NOT NULL AND "key_id" IS DISTINCT FROM $1) AS text) AS "historical_key_count",
            CAST(COUNT(*) FILTER (WHERE "status" IN ('pending', 'leased') AND "expires_at" > clock_timestamp() AND ("key_id" IS NULL OR BTRIM("key_id") = '')) AS text) AS "unknown_envelope_count",
            CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - MIN("created_at") FILTER (WHERE "status" = 'pending' AND "expires_at" > clock_timestamp() AND "key_id" IS DISTINCT FROM $1))) * 1000), 0) AS text) AS "oldest_pending_rotation_age_ms"
          FROM "intents"`,
          values: [input.activeKeyId]
        });
        if (!result.ok || !result.value[0]) return failure(ROTATION_HEALTH_UNAVAILABLE);
        const row = result.value[0];
        const values = [nonNegativeCount(row.pending_rotation_count), nonNegativeCount(row.leased_historical_count), nonNegativeCount(row.historical_key_count), nonNegativeCount(row.oldest_pending_rotation_age_ms), nonNegativeCount(row.unknown_envelope_count)];
        if (values.some(value => value === undefined)) return failure(ROTATION_HEALTH_UNAVAILABLE);
        return success({ pendingRotationCount: values[0]!, leasedHistoricalCount: values[1]!, historicalKeyCount: values[2]!, oldestPendingRotationAgeMs: values[3]!, unknownEnvelopeCount: values[4]! });
      } catch {
        return failure(ROTATION_HEALTH_UNAVAILABLE);
      }
    }
  };
}

/** Runs bounded ciphertext rewrap passes serially with supervisor retry and shutdown semantics. */
export function createInvitationDeliveryKeyRotationWorkerSupervisor(
  input: { readonly persistence: PersistencePort; readonly encryption: SecretEncryptionPort; readonly limit?: number },
  options: WorkerSupervisorOptions
): WorkerSupervisor {
  return createWorkerSupervisor(() => rotatePostgresInvitationDeliveryKeys(input), options);
}
