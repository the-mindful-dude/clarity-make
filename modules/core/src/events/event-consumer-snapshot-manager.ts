import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { EventConsumerCheckpointPort } from "../ports/event-consumer-checkpoint.js";
import type { EventConsumerSnapshotPort } from "../ports/event-consumer-snapshot.js";
import type { EventHistoryPort } from "../ports/event-history.js";
import type { PersistencePort, PersistenceSession } from "../ports/persistence.js";
import { createPostgresEventConsumerCheckpointTransactionAdapter } from "../adapters/postgres-event-consumer-checkpoint.js";
import { createPostgresEventConsumerSnapshotTransactionAdapter } from "../adapters/postgres-event-consumer-snapshot.js";

export interface EventConsumerSnapshotManagerOptions {
  readonly consumerId: string;
  readonly snapshots: EventConsumerSnapshotPort;
  readonly checkpoints: EventConsumerCheckpointPort;
  readonly history: EventHistoryPort;
  readonly persistence: PersistencePort;
  /** Replaces the projection state from the snapshot inside the supplied transaction. */
  readonly restore: (session: PersistenceSession, state: unknown, schemaVersion: number) => Promise<Result<void>>;
}
export interface RestoreEventConsumerSnapshotInput { readonly schemaVersion: number; readonly rebuildLeaseToken?: string; }
export interface EventConsumerSnapshotOperation {
  readonly snapshotRevision: number;
  readonly checkpointRevision: number;
  readonly cursor: string;
}
const INVALID: ApplicationError = {
  code: "INVALID_EVENT_CONSUMER_SNAPSHOT_OPERATION",
  message: "The consumer identity or snapshot schema version is invalid.",
  retryable: false
};
const CHECKPOINT_CHANGED: ApplicationError = {
  code: "EVENT_CONSUMER_SNAPSHOT_CHECKPOINT_CHANGED",
  message: "The consumer checkpoint changed while the snapshot operation was being prepared.",
  retryable: true
};
const RESTORE_FAILED: ApplicationError = {
  code: "EVENT_CONSUMER_SNAPSHOT_RESTORE_FAILED",
  message: "The projection snapshot could not be restored; the operation was rolled back.",
  retryable: true
};
function validOptions(id: string, version: number): boolean {
  return typeof id === "string" && id.trim().length > 0 && id.length <= 200 &&
    Number.isSafeInteger(version) && version >= 1 && version <= 32767;
}

/**
 * Coordinates versioned snapshot persistence and recovery with durable checkpoints.
 * Projection restore and checkpoint repositioning share one transaction.
 */
export function createEventConsumerSnapshotManager(options: EventConsumerSnapshotManagerOptions) {
  return {
    async save(
      schemaVersion: number,
      capture: (session: PersistenceSession) => Promise<Result<unknown>>
    ): Promise<Result<EventConsumerSnapshotOperation>> {
      if (!validOptions(options.consumerId, schemaVersion)) return failure(INVALID);
      const checkpoint = await options.checkpoints.load(options.consumerId);
      if (!checkpoint.ok) return failure(checkpoint.error);
      if (checkpoint.value.consumerId !== options.consumerId || !Number.isSafeInteger(checkpoint.value.revision) ||
          checkpoint.value.revision < 1 || typeof checkpoint.value.cursor !== "string" ||
          !checkpoint.value.cursor.length) {
        return failure({ code: "EVENT_CONSUMER_SNAPSHOT_CHECKPOINT_REQUIRED", message: "A snapshot can only be captured after the consumer has committed a replay checkpoint.", retryable: false });
      }
      const checkpointCursor = checkpoint.value.cursor;
      let operationError: ApplicationError | null = null;
      const tx = await options.persistence.transaction(async session => {
        await session.query({
          text: 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          values: [`event-consumer:${options.consumerId}`]
        });
        await session.query({ text: 'INSERT INTO "event_consumer_checkpoints" ("consumer_id", "cursor", "revision", "updated_at") VALUES ($1, NULL, 0, clock_timestamp()) ON CONFLICT ("consumer_id") DO NOTHING', values: [options.consumerId] });
        const locked = await session.query<{ cursor: string | null; revision: number }>({
          text: 'SELECT "cursor", "revision" FROM "event_consumer_checkpoints" WHERE "consumer_id" = $1 FOR UPDATE',
          values: [options.consumerId]
        });
        const current = locked[0];
        if (!current || Number(current.revision) !== checkpoint.value.revision || current.cursor !== checkpoint.value.cursor) {
          operationError = CHECKPOINT_CHANGED; throw new Error(CHECKPOINT_CHANGED.code);
        }
        // Hold the retention watermark stable while validating the cursor and
        // reading the projection state. Pruning takes FOR UPDATE on this row.
        const retention = await session.query<{ id: number }>({
          text: 'SELECT "id" FROM "event_log_retention_state" WHERE "id" = 1 FOR SHARE',
          values: []
        });
        if (retention.length !== 1) {
          operationError = { code: "EVENT_HISTORY_RETENTION_STATE_MISSING", message: "The event-history retention state is unavailable.", retryable: false };
          throw new Error(operationError.code);
        }
        const cursorCheck = await options.history.replay({ after: checkpointCursor, limit: 1 });
        if (!cursorCheck.ok) { operationError = cursorCheck.error; throw new Error(cursorCheck.error.code); }
        let captured: Result<unknown>;
        try { captured = await capture(session); }
        catch { captured = failure({ code: "EVENT_CONSUMER_SNAPSHOT_CAPTURE_FAILED", message: "The projection snapshot could not be captured.", retryable: true }); }
        if (!captured.ok) { operationError = captured.error; throw new Error(captured.error.code); }
        // Read the current snapshot after acquiring the consumer lock. A read
        // performed before the transaction can become stale while waiting for
        // another capture/restore operation to release that lock.
        const snapshots = createPostgresEventConsumerSnapshotTransactionAdapter(session);
        const existing = await snapshots.load(options.consumerId);
        if (!existing.ok) { operationError = existing.error; throw new Error(existing.error.code); }
        const saved = await snapshots.save({
          consumerId: options.consumerId, schemaVersion, cursor: checkpointCursor,
          state: captured.value, expectedRevision: existing.value?.revision ?? 0
        });
        if (!saved.ok) { operationError = saved.error; throw new Error(saved.error.code); }
        return { snapshotRevision: saved.value.revision, checkpointRevision: checkpoint.value.revision, cursor: saved.value.cursor };
      });
      return tx.ok ? success(tx.value) : failure(operationError ?? tx.error);
    },

    async restore(input: RestoreEventConsumerSnapshotInput): Promise<Result<EventConsumerSnapshotOperation>> {
      if (!validOptions(options.consumerId, input.schemaVersion) || (input.rebuildLeaseToken !== undefined && (typeof input.rebuildLeaseToken !== "string" || input.rebuildLeaseToken.length === 0))) return failure(INVALID);
      let operationError: ApplicationError | null = null;
      const tx = await options.persistence.transaction(async session => {
        await session.query({
          text: 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          values: [`event-consumer:${options.consumerId}`]
        });
        if (input.rebuildLeaseToken !== undefined) {
          const lease = await session.query<{ consumer_id: string }>({
            text: 'SELECT "consumer_id" FROM "event_consumer_rebuilds" WHERE "consumer_id" = $1 AND "status" = \'running\' AND "lease_token" = $2 AND "lease_expires_at" > clock_timestamp() FOR SHARE',
            values: [options.consumerId, input.rebuildLeaseToken]
          });
          if (lease.length !== 1) {
            operationError = { code: "EVENT_CONSUMER_REBUILD_LEASE_LOST", message: "The rebuild lease was lost before snapshot restoration.", retryable: true };
            throw new Error(operationError.code);
          }
        }
        await session.query({ text: 'INSERT INTO "event_consumer_checkpoints" ("consumer_id", "cursor", "revision", "updated_at") VALUES ($1, NULL, 0, clock_timestamp()) ON CONFLICT ("consumer_id") DO NOTHING', values: [options.consumerId] });
        const locked = await session.query<{ cursor: string | null; revision: number }>({
          text: 'SELECT "cursor", "revision" FROM "event_consumer_checkpoints" WHERE "consumer_id" = $1 FOR UPDATE',
          values: [options.consumerId]
        });
        const current = locked[0];
        if (!current || !Number.isSafeInteger(Number(current.revision)) || Number(current.revision) < 0) {
          operationError = CHECKPOINT_CHANGED; throw new Error(CHECKPOINT_CHANGED.code);
        }
        // Resolve the snapshot only after acquiring the same consumer lock used
        // by capture and replay. This prevents restoring a stale snapshot that
        // was read while another lifecycle operation was still in progress.
        const snapshots = createPostgresEventConsumerSnapshotTransactionAdapter(session);
        const loaded = await snapshots.load(options.consumerId);
        if (!loaded.ok) { operationError = loaded.error; throw new Error(loaded.error.code); }
        const snapshot = loaded.value;
        if (!snapshot) {
          operationError = { code: "EVENT_CONSUMER_SNAPSHOT_NOT_FOUND", message: "No durable snapshot exists for this consumer.", retryable: false };
          throw new Error(operationError.code);
        }
        if (snapshot.schemaVersion !== input.schemaVersion) {
          operationError = { code: "EVENT_CONSUMER_SNAPSHOT_VERSION_UNSUPPORTED", message: "The stored projection snapshot requires an explicit version migration before it can be restored.", retryable: false };
          throw new Error(operationError.code);
        }
        // Lock the retention watermark before validating the cursor. A concurrent
        // retention worker cannot invalidate the snapshot between validation and restore.
        const retention = await session.query<{ id: number }>({
          text: 'SELECT "id" FROM "event_log_retention_state" WHERE "id" = 1 FOR SHARE',
          values: []
        });
        if (retention.length !== 1) {
          operationError = { code: "EVENT_HISTORY_RETENTION_STATE_MISSING", message: "The event-history retention state is unavailable.", retryable: false };
          throw new Error(operationError.code);
        }
        const cursorCheck = await options.history.replay({ after: snapshot.cursor, limit: 1 });
        if (!cursorCheck.ok) { operationError = cursorCheck.error; throw new Error(cursorCheck.error.code); }
        let restored: Result<void>;
        try { restored = await options.restore(session, snapshot.state, snapshot.schemaVersion); }
        catch { restored = failure(RESTORE_FAILED); }
        if (!restored.ok) { operationError = restored.error; throw new Error(restored.error.code); }
        const checkpoints = createPostgresEventConsumerCheckpointTransactionAdapter(session);
        const advanced = await checkpoints.advance({
          consumerId: options.consumerId, expectedRevision: Number(current.revision), cursor: snapshot.cursor
        });
        if (!advanced.ok) { operationError = advanced.error; throw new Error(advanced.error.code); }
        return { snapshotRevision: snapshot.revision, checkpointRevision: advanced.value.revision, cursor: snapshot.cursor };
      });
      return tx.ok ? success(tx.value) : failure(operationError ?? tx.error);
    }
  };
}
