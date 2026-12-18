# @repo/core

Domain-neutral contracts and runtime primitives shared by Clarity product modules.

## Public entry points

- `@repo/core/client`: browser-safe result, actor/request context, event, port-token, API transport, authentication, persistence, typed event-transport, durable outbox, event-history, consumer-checkpoint, and secret-encryption contracts.
- `@repo/core/server`: common contracts plus port registry, event bus factory, module registry, module runtime, and server-only technical adapters.
- `@repo/core`: browser-safe common contracts only.

## Responsibilities

Defines stable Result/error types, trusted actor/request context, typed versioned events, port tokens/registry, generic module registration, and domain-neutral transport, authentication, persistence, event-transport, durable outbox, and secret-encryption contracts. Its server entry point adapts the technical API client, Supabase authentication/realtime, and PostgreSQL persistence packages. Provider-specific SDK details stay inside server adapters. The server-side outbox dispatcher coordinates leased records with event transport using at-least-once semantics. The PostgreSQL outbox adapter persists versioned events, uses atomic `FOR UPDATE SKIP LOCKED` claims, evaluates due/expired work using PostgreSQL's clock, sets lease expiry/publication/retry timestamps from the database clock, and fences publication/retry/dead-letter updates by the current lease token and unexpired lease. A transaction-bound adapter lets application services enqueue events through the same persistence transaction as domain writes. Callers must abort the surrounding transaction when enqueue returns a failed Result. Published events can be replayed in pages of up to 500 records using a validated opaque keyset cursor over `(published_at, id)`; the database maintains a matching B-tree index. Each page exposes a separate checkpoint cursor for the last returned event, including the final page. PostgreSQL consumer checkpoints use revision compare-and-set so competing workers cannot silently overwrite one another. A transaction-bound checkpoint adapter lets projection writes and progress advancement commit or roll back together. Event payloads are passed to PostgreSQL as parsed JSON values before the explicit `::jsonb` cast, so object and array payloads remain structured JSONB rather than JSON string scalars. Readers decode legacy JSON-string object/array payloads written by earlier adapter versions during the compatibility window. The immutable PostgreSQL event log is written atomically with outbox enqueue and is retained independently from delivery state. Its replay cursor uses a database-assigned, monotonically increasing recorded-at position; a singleton clock row serializes appends so later transactions cannot commit ahead of an earlier replay position. This creates a global append serialization point and should be revisited before high-volume multi-tenant scaling. Retention removes bounded batches and advances the retained-from watermark only after the entire requested prefix has been pruned. A cursor older than that watermark returns `EVENT_HISTORY_CURSOR_EXPIRED`; consumers must rebuild from a fresh snapshot rather than silently skip missing history. Database constraints enforce valid outbox state transitions. Core must remain free of product-domain policy.

## Context-bound secret encryption

`SecretEncryptionPort` is a provider-neutral contract for server-side encryption of recoverable secrets. It requires authenticated context containing purpose, tenant, resource type/identity, and canonical expiry. `createSecretEncryptionAad` produces a deterministic, versioned associated-data representation that binds both the tenant/resource/purpose/expiry context and the envelope's format version, algorithm, and key ID. An implementation must bind those exact UTF-8 bytes to an authenticated-encryption operation and reject decryption when any field differs.

Ciphertext envelopes carry a format version, algorithm identifier, and opaque key ID, alongside nonce, authentication tag, and ciphertext. The format version, algorithm, and key ID are authenticated as associated data; binary fields use canonical unpadded base64url encoding. Envelopes must never contain key material or plaintext. Providers must encrypt with the active key, retain historical key versions for decryption, and implement rewrapping under the active key without changing authenticated context. A key may be retired only after all dependent envelopes have been rewrapped or expired/deleted. The Node AES-GCM adapter rejects encryption and decryption when the authenticated expiry is at or before its injected clock; rewrapping therefore also refuses expired envelopes. Callers must still enforce expiry at the business-operation boundary before attempting delivery or other side effects. Including expiry in associated data prevents an attacker from extending it by editing stored metadata. Plaintext, tokens, and key material must never be written to logs or audit events.

The server entry point also exposes `createNodeSecretEncryptionAdapter`, an AES-256-GCM implementation with 96-bit random nonces, 128-bit authentication tags, authenticated context/key metadata, strict canonical base64url envelope validation, historical-key decryption, and active-key rewrapping. It accepts an injected `SecretEncryptionKeyProvider`; it does not read a static environment key or persist key material. Production must supply a managed KMS/HSM-backed provider with explicit key rotation/retention and least-privilege access. The repository does not yet select a KMS vendor or implement durable invitation-intent persistence/delivery. The existing shared `ENCRYPTION_KEY` utility does not satisfy the versioned key lifecycle contract and must not be used for durable invitation-token recovery.

## Durable outbox usage

Use `createPostgresEventOutboxTransactionAdapter(session)` only inside the
callback passed to `PersistencePort.transaction`. Enqueue the event through
that transaction-bound adapter after the domain write has succeeded, and throw
or return a transaction-aborting failure when enqueue returns `ok: false`.
The transaction owner must not swallow a failed Result: doing so would commit
the domain write without its corresponding outbox record.

The dispatcher claims bounded batches and must acknowledge, reschedule, or
terminally fail each record with the lease token returned by that claim. It
processes a batch with bounded concurrency (10 workers by default, configurable
from 1 to 100) and caps each claim at 500 records. This prevents large claims
from creating unbounded memory use or transport/acknowledgement fan-out. Invalid
batch limits and concurrency configuration are rejected before claiming records.
A custom retry-delay policy that throws or returns a negative/non-finite delay falls
back to the built-in bounded exponential backoff, preventing a faulty policy
from stranding a claimed record until lease expiry. A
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

## Immutable event history and retention

The standard and transaction-bound PostgreSQL outbox enqueue paths append the
same event envelope to `event_log` in the same SQL statement. Migration
`0008_event_history_retention` backfills existing outbox rows before enabling
this dual-write path. Deleting or compacting delivery rows does not delete
immutable event history.

Use `createPostgresEventHistoryAdapter(persistence)` for replay and retention.
Replay is bounded to 500 records and uses an opaque keyset cursor over a
transaction-serialized database `recorded_sequence`. Each append increments
the sequence while holding the singleton retention-state row lock, so a later
committed append cannot obtain a position ahead of an earlier in-flight append.
The event's `recorded_at` timestamp remains metadata and drives retention, not
cursor comparison. Sequence positions are exact and are not affected by
PostgreSQL timestamp precision or client timezone conversion.
This is a deliberate correctness/performance trade-off and a global contention
point; revisit it before high-throughput or multi-tenant scaling.

Retention uses `pruneBefore({ before, limit })` in bounded batches of at most
10,000 rows. Each pass locks the retention state, deletes only records strictly
older than the cutoff, and advances `retained_from` only after no older rows
remain. The cutoff must not be later than the database clock. A replay cursor
older than the published boundary fails with
`EVENT_HISTORY_CURSOR_EXPIRED`; a consumer must rebuild its projection from a
fresh snapshot and then resume from a cursor inside the retained window. Choose
retention windows longer than the maximum supported consumer outage/recovery
period. Event history is not an exactly-once processing guarantee: consumers
must still deduplicate by event ID and make projection effects idempotent.

## PostgreSQL JSONB query parameters

When a SQL predicate casts a bound parameter to `jsonb` (for example, containment with `@>`), pass the JavaScript object or array as the parameter value. Do not pre-serialize it with `JSON.stringify`: postgres.js binds a string as a JSON string scalar, so the predicate will not match an object payload. Serialize only when the SQL contract explicitly expects text. PostgreSQL integration tests exercise structured event payload storage and JSONB containment using native values.
