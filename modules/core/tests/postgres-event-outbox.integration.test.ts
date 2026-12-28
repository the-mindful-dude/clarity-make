import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createPostgresPersistenceAdapter } from "../src/adapters/postgres-persistence.js";
import { createPostgresEventOutboxAdapter, createPostgresEventOutboxTransactionAdapter } from "../src/adapters/postgres-event-outbox.js";
import {
  createPostgresEventConsumerCheckpointAdapter,
  createPostgresEventConsumerCheckpointTransactionAdapter
} from "../src/adapters/postgres-event-consumer-checkpoint.js";
import type { DomainEvent } from "../src/contracts/events.js";
import type { EventOutboxPort } from "../src/ports/event-outbox.js";
import { createPostgresEventHistoryAdapter } from "../src/adapters/postgres-event-history.js";
import type { PersistencePort } from "../src/ports/persistence.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL event outbox integration", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence = client ? createPostgresPersistenceAdapter(client) : undefined;
  const outbox = persistence ? createPostgresEventOutboxAdapter(persistence) : undefined;
  const eventHistory = persistence ? createPostgresEventHistoryAdapter(persistence) : undefined;
  const prefix = "outbox-it-" + randomUUID();

  function makeEvent(suffix: string): DomainEvent<"integration.test.v1", { suffix: string }> {
    return {
      id: prefix + "-" + suffix,
      type: "integration.test.v1",
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: prefix,
      payload: { suffix }
    };
  }

  // Claims are intentionally global to the outbox table. Keep each test isolated
  // so a claim can never consume another test's pending fixture event.
  beforeEach(async () => {
    if (!persistence) return;
    await persistence.query({
      text: 'DELETE FROM "event_log" WHERE "event_id" LIKE $1',
      values: [prefix + "%"]
    });
    await persistence.query({
      text: 'DELETE FROM "event_outbox" WHERE "id" LIKE $1',
      values: [prefix + "%"]
    });
    await persistence.query({
      text: 'DELETE FROM "event_consumer_checkpoints" WHERE "consumer_id" LIKE $1',
      values: [prefix + "%"]
    });
  });

  afterAll(async () => {
    if (persistence) {
      await persistence.query({
        text: 'DELETE FROM "event_log" WHERE "event_id" LIKE $1',
        values: [prefix + "%"]
      });
      await persistence.query({
        text: 'DELETE FROM "event_outbox" WHERE "id" LIKE $1',
        values: [prefix + "%"]
      });
      await persistence.query({
        text: 'DELETE FROM "event_consumer_checkpoints" WHERE "consumer_id" LIKE $1',
        values: [prefix + "%"]
      });
    }
    if (client) await client.end({ timeout: 5 });
  });

  it("makes enqueue idempotent and distributes concurrent claims without overlap", async () => {
    const store = outbox!;
    const events = Array.from({ length: 12 }, (_, index) => makeEvent(String(index)));
    for (const event of events) await expect(store.enqueue(event)).resolves.toMatchObject({ ok: true });
    await expect(store.enqueue(events[0]!)).resolves.toMatchObject({ ok: true });
    await expect(store.enqueue({
      ...events[0]!,
      payload: { suffix: "different-content-for-same-id" }
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "OUTBOX_EVENT_ID_CONFLICT", retryable: false }
    });

    const [workerA, workerB] = await Promise.all([
      store.claim({ limit: 6, leaseDurationMs: 24 * 60 * 60_000,
      maxAttempts: 8 }),
      store.claim({ limit: 6, leaseDurationMs: 24 * 60 * 60_000, maxAttempts: 8 })
    ]);

    expect(workerA.ok).toBe(true);
    expect(workerB.ok).toBe(true);
    if (!workerA.ok || !workerB.ok) throw new Error("Concurrent outbox claim failed");

    const idsA = workerA.value.map(record => record.event.id);
    const idsB = workerB.value.map(record => record.event.id);
    expect(new Set([...idsA, ...idsB]).size).toBe(12);
    expect(idsA).toHaveLength(6);
    expect(idsB).toHaveLength(6);
    expect(idsA.some(id => idsB.includes(id))).toBe(false);
  });

  it("recovers expired leases and rejects acknowledgement from the previous worker", async () => {
    const store = outbox!;
    const event = makeEvent("lease-recovery");
    await store.enqueue(event);
    const first = await store.claim({
      limit: 1,
      leaseDurationMs: 24 * 60 * 60_000,
      maxAttempts: 8
    });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("Initial claim failed");
    expect(first.value).toHaveLength(1);

    await persistence!.query({
      text: 'UPDATE "event_outbox" SET "lease_expires_at" = now() - interval \'1 second\' WHERE "id" = $1',
      values: [event.id]
    });
    const second = await store.claim({
      limit: 1,
      leaseDurationMs: 24 * 60 * 60_000,
      maxAttempts: 8
    });
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error("Recovery claim failed");
    expect(second.value).toHaveLength(1);
    expect(second.value[0]!.attempts).toBe(2);
    expect(second.value[0]!.leaseToken).not.toBe(first.value[0]!.leaseToken);

    await expect(store.markPublished(
      event.id,
      first.value[0]!.leaseToken
    )).resolves.toMatchObject({
      ok: false,
      error: { code: "OUTBOX_LEASE_LOST" }
    });

    await expect(store.markPublished(
      event.id,
      second.value[0]!.leaseToken
    )).resolves.toMatchObject({ ok: true });
  });

  it("renews only an active lease and refuses renewal after expiry", async () => {
    const store = outbox!; const event = makeEvent("lease-renewal");
    await expect(store.enqueue(event)).resolves.toMatchObject({ ok: true });
    const claimed = await store.claim({ limit: 500, leaseDurationMs: 30_000, maxAttempts: 8 });
    expect(claimed.ok).toBe(true); if (!claimed.ok) throw new Error("Lease renewal fixture claim failed");
    const lease = claimed.value.find(record => record.event.id === event.id);
    if (!lease) throw new Error("Lease renewal fixture event was not claimed");
    await expect(store.renewLease!(event.id, lease.leaseToken, 60_000)).resolves.toMatchObject({ ok: true });
    const extended = await persistence!.query<{ sufficiently_extended: boolean }>({ text: `SELECT "lease_expires_at" > clock_timestamp() + interval '50 seconds' AS "sufficiently_extended" FROM "event_outbox" WHERE "id" = $1`, values: [event.id] });
    expect(extended).toMatchObject({ ok: true, value: [{ sufficiently_extended: true }] });
    await persistence!.query({ text: `UPDATE "event_outbox" SET "lease_expires_at" = clock_timestamp() - interval '1 second' WHERE "id" = $1`, values: [event.id] });
    await expect(store.renewLease!(event.id, lease.leaseToken, 60_000)).resolves.toMatchObject({ ok: false, error: { code: "OUTBOX_LEASE_LOST" } });
  });

  it("reschedules retryable work and terminally fails after the next claim", async () => {
    const store = outbox!;
    const event = makeEvent("retry-terminal");
    await store.enqueue(event);
    const first = await store.claim({ limit: 1, leaseDurationMs: 24 * 60 * 60_000, maxAttempts: 8 });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("Initial claim failed");

    await expect(store.reschedule(
      event.id,
      first.value[0]!.leaseToken,
      60_000,
      "TEMPORARY_FAILURE"
    )).resolves.toMatchObject({ ok: true });

    const scheduled = await persistence!.query<{ is_future: boolean }>({
      text: 'SELECT "available_at" > clock_timestamp() AS "is_future" FROM "event_outbox" WHERE "id" = $1',
      values: [event.id]
    });
    expect(scheduled).toMatchObject({ ok: true, value: [{ is_future: true }] });

    // Advance only this fixture to the due state; claim eligibility itself uses the database clock.
    await persistence!.query({
      text: 'UPDATE "event_outbox" SET "available_at" = clock_timestamp() - interval \'1 second\' WHERE "id" = $1',
      values: [event.id]
    });
    const retry = await store.claim({
      limit: 1,
      leaseDurationMs: 24 * 60 * 60_000,
      maxAttempts: 8
    });
    expect(retry.ok).toBe(true);
    if (!retry.ok) throw new Error("Retry claim failed");
    expect(retry.value).toHaveLength(1);
    expect(retry.value[0]!.attempts).toBe(2);

    await expect(store.markFailed(
      event.id,
      retry.value[0]!.leaseToken,
      "PERMANENT_FAILURE"
    )).resolves.toMatchObject({ ok: true });

    // Other tests may still have valid processing leases; assert this terminal event is absent.
    const terminal = await store.claim({
      limit: 1,
      leaseDurationMs: 24 * 60 * 60_000,
      maxAttempts: 8
    });
    expect(terminal.ok).toBe(true);
    if (!terminal.ok) throw new Error("Terminal-state claim failed");
    expect(terminal.value.some(record => record.event.id === event.id)).toBe(false);
  });

  it("terminalizes retry-exhausted pending work atomically during claims", async () => {
    const store = outbox!;
    const event = makeEvent("retry-exhaustion");
    await store.enqueue(event);
    await persistence!.query({
      text: 'UPDATE "event_outbox" SET "attempts" = 8, "available_at" = clock_timestamp() + interval \'1 hour\' WHERE "id" = $1',
      values: [event.id]
    });

    await expect(store.claimWithSummary!({ limit: 1, leaseDurationMs: 30_000, maxAttempts: 8 }))
      .resolves.toMatchObject({ ok: true, value: { events: [], exhaustedCount: 1 } });
    const terminal = await persistence!.query<{ status: string; failure_code: string | null; lease_token: string | null }>({
      text: 'SELECT "status", "failure_code", "lease_token" FROM "event_outbox" WHERE "id" = $1',
      values: [event.id]
    });
    expect(terminal).toMatchObject({
      ok: true,
      value: [{ status: "failed", failure_code: "EVENT_OUTBOX_ATTEMPTS_EXHAUSTED", lease_token: null }]
    });
  });

  it("enforces persisted status and lease-state invariants", async () => {
    const store = outbox!;
    const event = makeEvent("database-invariants");
    await store.enqueue(event);

    const invalidStatus = await persistence!.query({
      text: 'UPDATE "event_outbox" SET "status" = $2 WHERE "id" = $1',
      values: [event.id, "unknown"]
    });
    expect(invalidStatus.ok).toBe(false);

    const invalidLease = await persistence!.query({
      text: 'UPDATE "event_outbox" SET "status" = $2 WHERE "id" = $1',
      values: [event.id, "processing"]
    });
    expect(invalidLease.ok).toBe(false);

    const claim = await store.claim({ limit: 1, leaseDurationMs: 24 * 60 * 60_000, maxAttempts: 8 });
    expect(claim).toMatchObject({ ok: true });
    if (!claim.ok) throw new Error("Outbox claim failed after rejected invalid updates");
    expect(claim.value[0]!.event.id).toBe(event.id);
  });

  it("commits and rolls back event enqueue with the surrounding domain transaction", async () => {
    const rolledBackEvent = makeEvent("transaction-rollback");
    const rolledBack = await persistence!.transaction(async session => {
      const transactionOutbox = createPostgresEventOutboxTransactionAdapter(session);
      const enqueued = await transactionOutbox.enqueue(rolledBackEvent);
      if (!enqueued.ok) throw new Error("Transactional enqueue failed");
      throw new Error("Force rollback after enqueue");
    });
    expect(rolledBack.ok).toBe(false);
    const rolledBackHistory = await persistence!.query<{ event_id: string }>({
      text: 'SELECT "event_id" FROM "event_log" WHERE "event_id" = $1',
      values: [rolledBackEvent.id]
    });
    expect(rolledBackHistory).toMatchObject({ ok: true, value: [] });

    const absent = await persistence!.query<{ id: string }>({
      text: 'SELECT "id" FROM "event_outbox" WHERE "id" = $1',
      values: [rolledBackEvent.id]
    });
    expect(absent).toMatchObject({ ok: true, value: [] });

    const committedEvent = makeEvent("transaction-commit");
    const committed = await persistence!.transaction(async session => {
      const transactionOutbox = createPostgresEventOutboxTransactionAdapter(session);
      const enqueued = await transactionOutbox.enqueue(committedEvent);
      if (!enqueued.ok) throw new Error("Transactional enqueue failed");
    });
    expect(committed.ok).toBe(true);
    const committedHistory = await persistence!.query<{ event_id: string; recorded_at: Date; payload: unknown }>({
      text: 'SELECT "event_id", "recorded_at", "payload" FROM "event_log" WHERE "event_id" = $1',
      values: [committedEvent.id]
    });
    expect(committedHistory).toMatchObject({
      ok: true, value: [{ event_id: committedEvent.id, recorded_at: expect.any(Date), payload: committedEvent.payload }]
    });

    const containedHistory = await persistence!.query<{ event_id: string }>({
      text: 'SELECT "event_id" FROM "event_log" WHERE "event_id" = $2 AND "payload" @> $1::jsonb',
      values: [committedEvent.payload, committedEvent.id]
    });
    expect(containedHistory).toMatchObject({
      ok: true,
      value: [{ event_id: committedEvent.id }]
    });

    const present = await persistence!.query<{ id: string }>({
      text: 'SELECT "id" FROM "event_outbox" WHERE "id" = $1',
      values: [committedEvent.id]
    });
    expect(present).toMatchObject({ ok: true, value: [{ id: committedEvent.id }] });
    await persistence!.query({
      text: 'DELETE FROM "event_outbox" WHERE "id" = $1',
      values: [committedEvent.id]
    });
  });

  it("can be recovered by a newly constructed adapter instance", async () => {
    const store = outbox!;
    const event = makeEvent("adapter-restart");
    await store.enqueue(event);
    const first = await store.claim({ limit: 1, leaseDurationMs: 24 * 60 * 60_000, maxAttempts: 8 });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("Initial claim failed");

    await persistence!.query({
      text: 'UPDATE "event_outbox" SET "lease_expires_at" = now() - interval \'1 second\' WHERE "id" = $1',
      values: [event.id]
    });
    const restartedOutbox: EventOutboxPort = createPostgresEventOutboxAdapter(persistence!);
    const recovered = await restartedOutbox.claim({
      limit: 1,
      leaseDurationMs: 24 * 60 * 60_000,
      maxAttempts: 8
    });
    expect(recovered).toMatchObject({ ok: true });
    if (!recovered.ok) throw new Error("Restart recovery claim failed");
    expect(recovered.value[0]!.event.id).toBe(event.id);
    expect(recovered.value[0]!.attempts).toBe(2);
  });
  it("replays immutable history after outbox deletion and enforces a bounded retention boundary", async () => {
    let baselineCursor: string | null = null;
    let baselineComplete = false;
    for (let pageNumber = 0; pageNumber < 1_000; pageNumber += 1) {
      const baseline = await eventHistory!.replay({ after: baselineCursor, limit: 500 });
      if (!baseline.ok) throw new Error("Could not establish event-history replay boundary");
      if (!baseline.value.hasMore) {
        baselineCursor = baseline.value.checkpointCursor ?? baselineCursor;
        baselineComplete = true;
        break;
      }
      baselineCursor = baseline.value.nextCursor;
    }
    expect(baselineComplete).toBe(true);
    const events = [makeEvent("history-retention-a"), makeEvent("history-retention-b"), makeEvent("history-retention-c")];
    for (const event of events) await expect(outbox!.enqueue(event)).resolves.toMatchObject({ ok: true });
    const firstPage = await eventHistory!.replay({ after: baselineCursor, limit: 2 });
    expect(firstPage).toMatchObject({ ok: true, value: { records: expect.any(Array), hasMore: true } });
    if (!firstPage.ok || !firstPage.value.nextCursor) throw new Error("Expected a paginated event-history result");
    expect(firstPage.value.records.map(record => record.event.id)).toEqual(events.slice(0,2).map(event => event.id));
    const cursorState = JSON.parse(decodeURIComponent(firstPage.value.nextCursor)) as {
      version: number; sequence: string; eventId: string;
    };
    expect(cursorState).toMatchObject({
      version: 2,
      eventId: events[1]!.id,
      sequence: firstPage.value.records[1]!.sequence
    });
    const cursorPredicate = await persistence!.query<{ event_id: string }>({
      text: `SELECT "event_id" FROM "event_log"
        WHERE "recorded_sequence" > $1::bigint
        ORDER BY "recorded_sequence" ASC`,
      values: [cursorState.sequence]
    });
    expect(cursorPredicate).toMatchObject({
      ok: true,
      value: [{ event_id: events[2]!.id }]
    });
    await persistence!.query({
      text: 'DELETE FROM "event_outbox" WHERE "id" LIKE $1',
      values: [prefix + "-history-retention-%"]
    });
    const secondPage = await eventHistory!.replay({ after: firstPage.value.nextCursor, limit: 2 });
    expect(secondPage).toMatchObject({
      ok: true, value: { records: [{ event: { id: events[2]!.id } }], hasMore: false }
    });
    const cutoffResult = await persistence!.query<{ cutoff: string }>({
      text: 'SELECT to_char(clock_timestamp() AT TIME ZONE \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\') AS "cutoff"',
      values: []
    });
    if (!cutoffResult.ok) throw new Error("Could not obtain database retention cutoff");
    const cutoff = cutoffResult.value[0]!.cutoff;
    let prunedTotal = 0;
    let complete = false;
    for (let batch=0; batch<1_000 && !complete; batch+=1) {
      const pruned = await eventHistory!.pruneBefore({ before: cutoff, limit: 2 });
      if (!pruned.ok) throw new Error("Event-history retention pass failed");
      prunedTotal += pruned.value.prunedCount;
      complete = pruned.value.complete;
    }
    expect(complete).toBe(true);
    expect(prunedTotal).toBeGreaterThanOrEqual(3);
    await expect(eventHistory!.replay({ after:firstPage.value.nextCursor, limit:2 })).resolves.toMatchObject({
      ok:false, error:{ code:"EVENT_HISTORY_CURSOR_EXPIRED", retryable:false }
    });
    await expect(eventHistory!.replay({ limit:10 })).resolves.toMatchObject({
      ok:true, value:{ records:[], hasMore:false }
    });
  });

  it("installs the published-event keyset index", async () => {
    const indexes = await persistence!.query<{ indexname: string }>({
      text: `SELECT "indexname" FROM "pg_indexes"
        WHERE "schemaname" = 'public'
          AND "tablename" = 'event_outbox'
          AND "indexname" = 'event_outbox_published_cursor_idx'`,
      values: []
    });
    expect(indexes).toMatchObject({
      ok: true,
      value: [{ indexname: "event_outbox_published_cursor_idx" }]
    });
  });


  it("persists consumer progress with compare-and-set and transaction rollback", async () => {
    const consumerId = prefix + "-projection";
    const checkpoints = createPostgresEventConsumerCheckpointAdapter(persistence!);
    await expect(checkpoints.load(consumerId)).resolves.toMatchObject({
      ok: true,
      value: { consumerId, cursor: null, revision: 0, updatedAt: null }
    });

    const rolledBackEvent = makeEvent("checkpoint-transaction-rollback");
    const rolledBack = await persistence!.transaction(async session => {
      const transactionOutbox = createPostgresEventOutboxTransactionAdapter(session);
      const transactionCheckpoints = createPostgresEventConsumerCheckpointTransactionAdapter(session);
      const enqueued = await transactionOutbox.enqueue(rolledBackEvent);
      if (!enqueued.ok) throw new Error("Transactional outbox enqueue failed");
      const advanced = await transactionCheckpoints.advance({
        consumerId,
        expectedRevision: 0,
        cursor: "cursor-rolled-back"
      });
      if (!advanced.ok) throw new Error("Transactional checkpoint advance failed");
      throw new Error("Force rollback after both writes");
    });
    expect(rolledBack.ok).toBe(false);
    await expect(checkpoints.load(consumerId)).resolves.toMatchObject({
      ok: true,
      value: { cursor: null, revision: 0 }
    });
    const rolledBackEventRow = await persistence!.query<{ id: string }>({
      text: 'SELECT "id" FROM "event_outbox" WHERE "id" = $1',
      values: [rolledBackEvent.id]
    });
    expect(rolledBackEventRow).toMatchObject({ ok: true, value: [] });

    const committedEvent = makeEvent("checkpoint-transaction-commit");
    const committed = await persistence!.transaction(async session => {
      const transactionOutbox = createPostgresEventOutboxTransactionAdapter(session);
      const transactionCheckpoints = createPostgresEventConsumerCheckpointTransactionAdapter(session);
      const enqueued = await transactionOutbox.enqueue(committedEvent);
      if (!enqueued.ok) throw new Error("Transactional outbox enqueue failed");
      const advanced = await transactionCheckpoints.advance({
        consumerId,
        expectedRevision: 0,
        cursor: "cursor-1"
      });
      if (!advanced.ok) throw new Error("Transactional checkpoint advance failed");
      return advanced.value;
    });
    expect(committed).toMatchObject({
      ok: true,
      value: { consumerId, cursor: "cursor-1", revision: 1 }
    });
    const committedEventRow = await persistence!.query<{ id: string }>({
      text: 'SELECT "id" FROM "event_outbox" WHERE "id" = $1',
      values: [committedEvent.id]
    });
    expect(committedEventRow).toMatchObject({
      ok: true,
      value: [{ id: committedEvent.id }]
    });

    const [workerA, workerB] = await Promise.all([
      checkpoints.advance({ consumerId, expectedRevision: 1, cursor: "cursor-2a" }),
      checkpoints.advance({ consumerId, expectedRevision: 1, cursor: "cursor-2b" })
    ]);
    expect([workerA.ok, workerB.ok].filter(Boolean)).toHaveLength(1);
    expect([workerA, workerB].filter(result => !result.ok)).toHaveLength(1);
    const missingCheckpoint = await checkpoints.advance({
      consumerId: prefix + "-missing-revision",
      expectedRevision: 1,
      cursor: "must-not-insert"
    });
    expect(missingCheckpoint).toMatchObject({
      ok: false,
      error: { code: "EVENT_CONSUMER_CHECKPOINT_CONFLICT" }
    });

    const current = await checkpoints.load(consumerId);
    expect(current.ok).toBe(true);
    if (!current.ok) throw new Error("Checkpoint reload failed");
    expect(current.value.revision).toBe(2);
    expect(["cursor-2a", "cursor-2b"]).toContain(current.value.cursor);
  });


  it("enforces consumer checkpoint identity, cursor, and revision invariants", async () => {
    const consumerId = prefix + "-checkpoint-invariants";
    const checkpoints = createPostgresEventConsumerCheckpointAdapter(persistence!);
    const created = await checkpoints.advance({
      consumerId,
      expectedRevision: 0,
      cursor: "cursor-1"
    });
    expect(created.ok).toBe(true);

    const invalidRevision = await persistence!.query({
      text: 'UPDATE "event_consumer_checkpoints" SET "revision" = -1 WHERE "consumer_id" = $1',
      values: [consumerId]
    });
    expect(invalidRevision.ok).toBe(false);

    const invalidCursor = await persistence!.query({
      text: 'UPDATE "event_consumer_checkpoints" SET "cursor" = NULL WHERE "consumer_id" = $1',
      values: [consumerId]
    });
    expect(invalidCursor.ok).toBe(false);

    const invalidIdentity = await persistence!.query({
      text: 'INSERT INTO "event_consumer_checkpoints" ("consumer_id", "cursor", "revision") VALUES ($1, NULL, 0)',
      values: ["   "]
    });
    expect(invalidIdentity.ok).toBe(false);
  });

  it("replays published events across pages without gaps or duplicates", async () => {
    const store = outbox!;
    const events = [makeEvent("replay-a"), makeEvent("replay-b"), makeEvent("replay-c")];
    for (const event of events) await expect(store.enqueue(event)).resolves.toMatchObject({ ok: true });

    const fixtureIds = new Set(events.map(event => event.id));
    // Set up only this test's rows as published. Claim is deliberately global
    // across the outbox, so using it here would make replay pagination depend
    // on unrelated pending fixtures and worker activity in other tests.
    const sharedPublishedAt = "2026-12-01T00:00:00.123456Z";
    for (const event of events) {
      await expect(persistence!.query({
        text: 'UPDATE "event_outbox" SET "status" = \'published\', "published_at" = $2::timestamptz WHERE "id" = $1',
        values: [event.id, sharedPublishedAt]
      })).resolves.toMatchObject({ ok: true });
    }

    const replayedIds = new Set<string>();
    const checkpoints = createPostgresEventConsumerCheckpointAdapter(persistence!);
    const consumerId = prefix + "-replay-consumer";
    let checkpoint = await checkpoints.load(consumerId);
    if (!checkpoint.ok) throw new Error("Replay checkpoint load failed");
    let cursor: string | null = null;
    for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
      const page = await store.replayPublished({ after: cursor, limit: 2 });
      expect(page.ok).toBe(true);
      if (!page.ok) throw new Error("Published event replay failed");
      for (const event of page.value.events) {
        expect(replayedIds.has(event.id), `duplicate event ${event.id} on page ${pageNumber}; cursor=${cursor ?? "initial"}`).toBe(false);
        replayedIds.add(event.id);
      }
      if (page.value.checkpointCursor) {
        const advanced = await checkpoints.advance({
          consumerId,
          expectedRevision: checkpoint.value.revision,
          cursor: page.value.checkpointCursor
        });
        expect(advanced.ok).toBe(true);
        if (!advanced.ok) throw new Error("Replay checkpoint advance failed");
        checkpoint = advanced;
      }
      if (!page.value.hasMore) break;
      expect(page.value.nextCursor).toBeTruthy();
      // Resume from the durable checkpoint rather than the in-memory page cursor.
      cursor = checkpoint.value.cursor;
    }

    for (const id of fixtureIds) expect(replayedIds.has(id)).toBe(true);
    const persisted = await checkpoints.load(consumerId);
    expect(persisted).toMatchObject({
      ok: true,
      value: { revision: expect.any(Number), cursor: expect.any(String) }
    });
  });

});
