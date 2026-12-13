# @repo/core

Domain-neutral contracts and runtime primitives shared by Clarity product modules.

## Public entry points

- `@repo/core/client`: browser-safe result, actor/request context, event, port-token, API transport, authentication, persistence, typed event-transport, durable outbox, and consumer-checkpoint contracts.
- `@repo/core/server`: common contracts plus port registry, event bus factory, module registry, module runtime, and server-only technical adapters.
- `@repo/core`: browser-safe common contracts only.

## Responsibilities

Defines stable Result/error types, trusted actor/request context, typed versioned events, port tokens/registry, generic module registration, and domain-neutral transport, authentication, persistence, event-transport, and durable outbox contracts. Its server entry point adapts the technical API client, Supabase authentication/realtime, and PostgreSQL persistence packages. Provider-specific SDK details stay inside server adapters. The server-side outbox dispatcher coordinates leased records with event transport using at-least-once semantics. The PostgreSQL outbox adapter persists versioned events, uses atomic `FOR UPDATE SKIP LOCKED` claims, evaluates due/expired work using PostgreSQL's clock, sets lease expiry/publication/retry timestamps from the database clock, and fences publication/retry/dead-letter updates by the current lease token and unexpired lease. A transaction-bound adapter lets application services enqueue events through the same persistence transaction as domain writes. Callers must abort the surrounding transaction when enqueue returns a failed Result. Published events can be replayed in pages of up to 500 records using a validated opaque keyset cursor over `(published_at, id)`; the database maintains a matching B-tree index. Each page exposes a separate checkpoint cursor for the last returned event, including the final page. PostgreSQL consumer checkpoints use revision compare-and-set so competing workers cannot silently overwrite one another. A transaction-bound checkpoint adapter lets projection writes and progress advancement commit or roll back together. This is a replay view over retained outbox rows, not a separately retained event store or a guarantee of exactly-once consumer processing. Database constraints enforce valid outbox state transitions. Core must remain free of product-domain policy.

## Durable outbox usage

Use `createPostgresEventOutboxTransactionAdapter(session)` only inside the
callback passed to `PersistencePort.transaction`. Enqueue the event through
that transaction-bound adapter after the domain write has succeeded, and throw
or return a transaction-aborting failure when enqueue returns `ok: false`.
The transaction owner must not swallow a failed Result: doing so would commit
the domain write without its corresponding outbox record.

The dispatcher claims bounded batches and must acknowledge, reschedule, or
terminally fail each record with the lease token returned by that claim. A
worker must stop acting on a record after its lease expires; a later worker may
already own a new lease. Delivery is at-least-once, so transport consumers must
deduplicate by event ID and make side effects idempotent. Re-enqueuing the
same event ID with identical content is idempotent; reusing that ID with a
different type, version, timestamp, correlation ID, or payload returns a
non-retryable event identity conflict instead of silently dropping the new event.

`replayPublished` is a bounded administrative/read-side scan of currently
retained published outbox rows. Its cursor is a keyset position, not a durable
consumer checkpoint: consumers that need resumable delivery must persist their
own checkpoint atomically with their projection/side effect. Advance only after all events in the page have been applied; use the transaction-bound checkpoint adapter in the same `PersistencePort.transaction` callback as projection writes. The transaction owner must abort the transaction when `advance` returns a failed Result; swallowing a conflict would commit projection changes without checkpoint progress. A stale expected revision returns a retryable conflict, requiring the consumer to reload and reconcile rather than overwrite another worker's progress. The checkpoint stores the opaque replay cursor, not event payloads. Retention or
deletion of outbox rows can invalidate a previously issued replay position's
history; no independent event-log retention guarantee is implied.

## Tests

Contract tests live in `modules/core/tests/` and run in the repository Vitest modules project. PostgreSQL integration tests run when `DATABASE_URL` is available; CI provisions PostgreSQL, applies migrations, and runs them. Provider adapters use injectable interfaces so their contract tests do not require live credentials.
