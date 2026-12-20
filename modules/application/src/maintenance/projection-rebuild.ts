import type { DomainEvent, PersistencePort, PersistenceSession, Result } from "@repo/core/client";
import {
  createEventConsumerRebuildWorker,
  createEventHistoryConsumer,
  createEventConsumerSnapshotManager,
  createPostgresEventConsumerCheckpointAdapter,
  createPostgresEventConsumerRebuildLeaseAdapter,
  createPostgresEventConsumerSnapshotAdapter,
  createPostgresEventHistoryAdapter,
  createPostgresEventConsumerRebuildHealthReader
} from "@repo/core/server";
import type { EventConsumerRebuildHealthReader } from "@repo/core/server";

export interface PostgresEventConsumerRebuildOptions {
  readonly persistence: PersistencePort;
  readonly consumerId: string;
  readonly schemaVersion: number;
  /** Replace the complete projection state represented by a snapshot, in the supplied transaction. */
  readonly restoreProjection: (session: PersistenceSession, state: unknown, schemaVersion: number) => Promise<Result<void>>;
  /** Apply one event in the same transaction that advances the consumer checkpoint. */
  readonly applyProjection: (session: PersistenceSession, event: DomainEvent) => Promise<Result<void>>;
  readonly leaseSeconds?: number;
  readonly batchSize?: number;
  readonly maxBatches?: number;
}

/** Composes PostgreSQL history, checkpoint, snapshot and fenced lease adapters into a bounded rebuild worker. */
export function createPostgresEventConsumerRebuildWorker(input: PostgresEventConsumerRebuildOptions) {
  const history = createPostgresEventHistoryAdapter(input.persistence);
  const checkpoints = createPostgresEventConsumerCheckpointAdapter(input.persistence);
  const snapshots = createPostgresEventConsumerSnapshotAdapter(input.persistence);
  const snapshotManager = createEventConsumerSnapshotManager({
    consumerId: input.consumerId, snapshots, checkpoints, history, persistence: input.persistence,
    restore: input.restoreProjection
  });
  return createEventConsumerRebuildWorker({
    consumerId: input.consumerId,
    leases: createPostgresEventConsumerRebuildLeaseAdapter(input.persistence),
    checkpoints,
    restoreSnapshot: leaseToken => snapshotManager.restore({ schemaVersion: input.schemaVersion, rebuildLeaseToken: leaseToken }),
    createConsumer: leaseToken => createEventHistoryConsumer({
      consumerId: input.consumerId, history, checkpoints, persistence: input.persistence,
      apply: input.applyProjection, rebuildLeaseToken: leaseToken
    }),
    leaseSeconds: input.leaseSeconds ?? 120,
    batchSize: input.batchSize ?? 250,
    maxBatches: input.maxBatches ?? 20
  });
}

/** Exposes aggregate-only metrics for authenticated operational surfaces. */
export function createPostgresEventConsumerRebuildHealthReaderForApplication(input: { readonly persistence: PersistencePort }): EventConsumerRebuildHealthReader {
  return createPostgresEventConsumerRebuildHealthReader(input.persistence);
}
