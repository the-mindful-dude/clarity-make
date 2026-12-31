# @repo/core

Domain-neutral contracts and runtime primitives shared by Clarity product modules.

## Public entry points

- `@repo/core/client`: browser-safe result, actor/request context, event, port-token, API transport, authentication, persistence, typed event-transport, durable outbox, event-history, consumer-checkpoint, secret-encryption, and invitation-delivery contracts.
- `@repo/core/server`: common contracts plus port registry, event bus factory, module registry, module runtime, and server-only technical adapters.
- `@repo/core`: browser-safe common contracts only.

## Responsibilities

Defines stable Result/error types, trusted actor/request context, typed versioned events, port tokens/registry, generic module registration, and domain-neutral transport, authentication, persistence, event-transport, durable outbox, and secret-encryption contracts. Its server entry point adapts technical workspace packages and PostgreSQL persistence. Provider-specific SDK details stay inside server adapters. The server-side outbox dispatcher coordinates leased records with event transport using at-least-once semantics. PostgreSQL outbox claims use `FOR UPDATE SKIP LOCKED`, database-clock lease expiry and due-work eligibility, and lease-token-fenced updates. Event history and consumer checkpoints use bounded keyset replay and compare-and-set revisions. Core must remain free of product-domain policy.

## Context-bound secret encryption

`SecretEncryptionPort` defines versioned ciphertext envelopes and authenticated purpose, tenant, resource identity and expiry context. The Node AES-256-GCM adapter uses an injected key provider, historical-key decryption and active-key rewrapping. Production must supply a managed KMS/HSM-backed provider; no static-key fallback is permitted.

## Durable invitation delivery

`InvitationDeliveryIntentRepositoryPort` stores only authenticated ciphertext for recipient address and bearer token. Its `create(session, input)` operation is transaction-bound: callers encrypt the payload first, then create the intent using the same `PersistenceSession` as invitation issuance. This allows invitation state, audit/outbox records and delivery intent to commit or roll back together. The PostgreSQL adapter enforces one intent per invitation, bounded `FOR UPDATE SKIP LOCKED` claims, database-clock expiry, lease expiry recovery and fencing on every acknowledgement/retry/dead-letter update. It exposes a lease revalidation operation so a dispatcher can skip work cancelled or reclaimed after the initial batch claim. The dispatcher revalidates the lease before decryption and again before the external provider call, then renews the fenced lease for a full configured duration immediately before sending. This reduces duplicate delivery risk when decryption consumes most of a lease; a provider request that itself outlives the renewed lease still relies on provider idempotency. Revocation can cancel pending or leased work by invitation identity.

`createInvitationDeliveryDispatcher` decrypts with the same tenant/resource/purpose/expiry context, validates a bounded, whitespace-free recipient address and a 32-byte base64url invitation token before sending through an injected transport. The transport contract requires idempotency by intent ID because a process may crash after provider acceptance but before database acknowledgement. Retry delay is bounded exponential backoff; attempts and terminal failures are persisted. The dispatcher processes each claimed batch with configurable bounded concurrency (default 5, maximum 20), revalidates each lease before decryption, and reports delivered, retried, failed and skipped counts. A separate PostgreSQL health reader returns aggregate status counts and oldest pending/leased intent ages (measured from creation, not lease start) without tenant identifiers, recipient addresses, ciphertext or tokens. Expired ciphertext is rejected by the encryption adapter before delivery.

These primitives are provider-neutral and are integrated with Organization/Workspace invitation issuance, replacement, revocation, acceptance and expiry through the application composition root. The application exposes an explicitly invoked worker factory. No email provider, production KMS/HSM or scheduler has been selected. Do not claim production delivery readiness until approved managed key management, transport, scheduling, monitoring and deployment-level integration are configured and verified.


The PostgreSQL claim operation enforces the configured attempt ceiling before handing work to a worker. Expired leases at or beyond the ceiling transition to a terminal failed state with `INVITATION_DELIVERY_ATTEMPTS_EXHAUSTED`; they are not sent again after worker crashes or lease expiry.


The aggregate health snapshot also separates immediately runnable pending work, expired active leases, retry-ceiling dead letters, and the age of the oldest failed intent. These signals are aggregate-only and use the database clock; they do not expose tenant or recipient data.

The event outbox dispatcher now enforces a configurable total-attempt ceiling (default 8, maximum 20) in the atomic PostgreSQL claim operation. Pending events at the ceiling and expired processing leases at the ceiling are transitioned to terminal `failed` with `EVENT_OUTBOX_ATTEMPTS_EXHAUSTED` before any worker can reclaim them. This prevents crashed workers and repeated transient failures from producing unbounded delivery attempts.

## Event outbox operational visibility

The server-only PostgreSQL event-outbox health reader reports aggregate pending, processing, published and failed counts; runnable pending work; expired processing leases; retry-ceiling failures; and oldest pending, processing and failed event ages. All age calculations use the PostgreSQL clock. The snapshot deliberately excludes event IDs, payloads, correlation IDs and tenant information. The application exposes a factory through its server maintenance entry point; deployment code remains responsible for authenticating and authorizing access to operational metrics.


The PostgreSQL outbox claim optionally reports the number of retry-exhausted records terminalized in that exact atomic claim. The dispatcher includes these database-side transitions in the batch `deadLettered` count, including empty-claim batches. Legacy EventOutboxPort implementations remain compatible through the original claim method.


The event-outbox dispatcher renews each active lease with its current fencing token immediately before transport publication. PostgreSQL refuses renewal when the lease has expired, the status changed, or another worker has reclaimed the event; in those cases the dispatcher does not invoke the transport. This narrows the claim-to-publish expiry window but does not eliminate duplicates when a transport request outlives the renewed lease or succeeds before acknowledgement fails. Consumers and transports must retain idempotency protections. Legacy EventOutboxPort adapters may omit the optional renewal method for compatibility, but production adapters should implement it.


## Transactional event-history consumers

The server-only `createEventHistoryConsumer` processes one bounded keyset-replay page per invocation. It applies every event through a caller-supplied projection handler using the same PostgreSQL transaction session that advances the consumer checkpoint. Projection failure or checkpoint compare-and-set conflict aborts the transaction, preventing partial page application or progress loss. Consumers should make projection writes idempotent and schedule repeated bounded invocations while `hasMore` is true. A cursor that falls behind the event-history retention watermark remains a hard recovery condition requiring projection rebuild from a fresh snapshot.


The replay consumer validates checkpoint identity/revision and page shape before opening a write transaction. Projection-handler and checkpoint compare-and-set errors are preserved as structured application errors instead of being obscured by the persistence transaction wrapper. Unexpected projection exceptions return a sanitized retryable projection failure; no exception details or event payloads are exposed.


Replay pages are validated before projection writes: event identities must be unique, sequence positions strictly increase, event metadata and timestamps must decode, and page cursors must advance consistently. A continuation cursor must match the page checkpoint cursor; a terminal page must not advertise a continuation. Empty pages cannot claim more work. These checks prevent malformed adapters from causing duplicate application, checkpoint stalls or skipped replay ranges.


### Contiguous event-history retention

Retention pruning removes only a contiguous prefix of the event sequence. It serializes pruning through the retention-state row and waits for conflicting event-row locks rather than skipping locked rows. The replay sequence watermark advances atomically with each committed prune batch, not only after the entire cutoff is drained. This ensures a consumer cursor inside already-pruned history is rejected immediately, including while a multi-batch retention run is incomplete. A clock-regression guard stops pruning before the first sequence whose recorded timestamp is at or beyond the requested cutoff, preventing timestamp anomalies from creating sequence gaps.


### Versioned projection snapshots and recovery

- Added durable per-consumer snapshots with explicit schema versions, replay cursor, JSON state and independent compare-and-set revisions. Snapshot payloads are bounded to 1 MiB at the core adapter boundary.
- Added a server-side snapshot manager. Its capture callback reads projection state inside the snapshot transaction after the manager locks and revalidates the committed checkpoint. The retention watermark is held with a shared row lock while the cursor is checked and the snapshot is captured.
- Recovery rejects missing snapshots, unsupported schema versions and snapshots whose cursor has expired from event history. The retention watermark remains locked during cursor validation and restore, preventing concurrent pruning from invalidating the snapshot mid-recovery. Projection restoration and checkpoint repositioning execute in one database transaction; a failed restore or stale checkpoint rolls back both.
- Snapshot state is application-defined. Deployments must provide deterministic serialization and a restore callback that replaces the projection rather than merging stale state. Version migrations must be explicit; the manager does not reinterpret old payloads.


- Replay treats a cursor at `retained_from_sequence - 1` as resumable: that cursor has already incorporated every pruned event and can safely continue from the first retained sequence. Only cursors strictly earlier than that position are expired.


- Consumer batch processing, snapshot capture and snapshot restore acquire the same transaction-scoped PostgreSQL advisory lock keyed by consumer ID before touching projection state. This serializes lifecycle operations for one consumer while allowing unrelated consumers to progress independently.


- Snapshot reads used by capture and recovery are performed only after the per-consumer advisory lock is held and within the lifecycle transaction. This prevents a restore from applying a snapshot that was read before waiting behind a concurrent capture, and avoids stale snapshot revisions during capture.


## Durable projection rebuild coordination

The rebuild lease port persists one rebuild lifecycle record per consumer. PostgreSQL acquisition is atomic and permits a new generation only when the previous generation is terminal or its lease has expired. Every lease has a database-generated fencing token; renew, progress, completion and failure updates require that token and an unexpired lease. Progress counters, last committed replay cursor, sanitized failure code and revision are durable for operational inspection. This primitive coordinates rebuild workers but does not itself schedule them or replace projection-specific reset/replay handlers.


### Resumable projection rebuild worker

- Added bounded rebuild orchestration that acquires a durable fenced lease, restores a snapshot only when no committed checkpoint exists, resumes from the durable checkpoint, renews ownership before each replay batch, records committed progress, and completes or explicitly yields the lease.
- Replay transactions configured with the acquired lease token verify ownership and database-clock expiry under a shared row lock in the same transaction as projection writes and checkpoint advancement. A reclaimed worker cannot apply a stale batch.
- The checkpoint is authoritative across crashes. If a replay page commits but the process stops before recording lease progress, the next invocation reconciles lease metadata from the committed checkpoint without restoring or replaying committed projection state.
- Expired running leases preserve their cursor and counters when reclaimed; terminal rebuilds begin a fresh progress generation. Yielding expires the current lease immediately while preserving progress for the next bounded invocation.


### Projection rebuild operational metrics and integration coverage

The PostgreSQL rebuild health reader returns aggregate lifecycle counts, expired lease count, oldest running/failed ages and cumulative replay counters. It intentionally does not return consumer IDs, lease tokens or replay cursors. Database integration coverage verifies competing acquisitions serialize to one owner, expired lease recovery changes the fencing token while preserving committed cursor/counters, the old token is rejected, terminal completion starts a clean generation, and aggregate health observes the resulting lifecycle.

### Rebuild worker input validation

The bounded rebuild worker treats the committed checkpoint as the sole recovery authority and validates it both before replay and after an initial snapshot restore. Every replay result must include an explicit boolean continuation flag, a safe non-negative processed count no larger than the requested page size, a bounded cursor, and a valid checkpoint revision. Empty pages must preserve the exact current cursor and revision and cannot advertise more work; non-empty pages must advance both cursor and revision. Malformed adapter output fails the fenced rebuild rather than being interpreted as end-of-history, preventing premature completion or unaccounted progress.


### Invitation delivery cancellation and secret erasure

Cancelling a pending or leased delivery intent now clears its encrypted payload in the same database update that changes its status and removes its lease. This applies to both transaction-scoped cancellation and resource-level cancellation, preventing cancelled invitation credentials from remaining decryptable at rest. Lease fencing remains intact: a cancelled intent cannot be renewed, marked delivered, or rescheduled by a worker holding an old token.

Terminal invitation delivery states (delivered, failed, retry-exhausted and expired) erase the encrypted recipient/token envelope in the same SQL transition that closes the intent and clears its lease. Retryable pending work retains its ciphertext only while it remains eligible for another attempt; cancelled work is erased as well.


### Invitation delivery retry scheduling

Retryable delivery failures use bounded exponential backoff with a stable per-intent jitter factor (20% by default, configurable from 0% to 50%). The factor is derived from the intent ID and attempt number, so retries remain reproducible across process restarts while avoiding synchronized retry waves during provider outages. The configured maximum delay remains a hard ceiling.


### Multi-tenant invitation delivery fairness

PostgreSQL invitation claims interleave eligible intents by each tenant's position in its own queue. A tenant contributes its oldest eligible intent in the first round before any tenant contributes a second; subsequent rounds continue the same way. A short, database-clock rotation bucket hashes tenant IDs to vary which tenants lead when a worker batch is smaller than the number of active tenants. Row locking still uses `FOR UPDATE SKIP LOCKED`, and the existing attempt ceiling, expiry transitions and lease-token fencing remain in the atomic claim statement. This is batch-level queue fairness, not a strict global rate limit or a guarantee of equal provider throughput.


### Persistent invitation delivery tenant fairness

Invitation delivery claims maintain a durable service position per tenant in
`invitation_delivery_tenant_fairness`. The claim transaction lazily seeds
scheduler rows for tenants with due, non-expired work, locks the least recently
served tenant rows with `FOR UPDATE SKIP LOCKED`, and interleaves each selected
tenant's queue by position. Only tenants whose intents are actually leased have
their service timestamp advanced, using one statement timestamp for the batch.
This preserves round-robin progress across successive batch-size-one calls and
coordinates concurrent workers without a process-local cursor. When a batch is
larger than the active tenant count, later queue positions fill remaining slots.
The scheduler stores no invitation payload or identity data.


### Invitation delivery scheduler lifecycle and concurrency

The claim transaction prunes tenant scheduler rows only after a tenant has no
pending or leased, unexpired intents. Delayed retries and active leases retain
their service position; terminal and expired queues do not leave permanent
scheduler records behind. Cleanup runs before lazy seeding in the same
transaction, so tenants with newly eligible work are re-created before claims.
Concurrent batch-size-one workers coordinate on distinct scheduler rows through
row-level locks and SKIP LOCKED. PostgreSQL integration coverage verifies orphan
pruning, retention of delayed and actively leased tenants, and simultaneous
claims across multiple active tenants.


Tenant service order uses a database sequence rather than wall-clock timestamps as its primary fairness key. This guarantees strict monotonic ordering across successive claims even when multiple claims occur within the same timestamp precision window; timestamps remain diagnostic metadata. Sequence gaps after transaction rollbacks are expected and do not affect fairness.


### Fenced lease heartbeats during external delivery

Both durable dispatchers now renew their current database lease at one-third of the configured lease duration while an external transport request remains in flight. Renewal calls are serialized to prevent overlapping database writes. If renewal fails or the fencing token is no longer current, the worker refuses to acknowledge or reschedule the record after the transport returns; the resulting at-least-once duplicate risk remains bounded by provider/consumer idempotency. Unit coverage holds transport promises open across multiple lease intervals for both event publication and invitation email delivery.


Lease heartbeats use serialized, fenced renewals during external delivery. A renewal request that does not settle within one heartbeat interval is treated as lease loss, and remains the sole in-flight renewal until it settles; this prevents a stalled persistence call from spawning overlapping database writes. A completed transport operation waits at most one additional heartbeat interval for an outstanding renewal before returning. Dispatchers must not acknowledge or reschedule work after the lease fence is lost.


### Mandatory event-outbox lease renewal

- Made lease renewal a required EventOutboxPort capability. Every dispatcher implementation must prove ownership immediately before publishing and keep the same fenced lease alive during long-running transport work; an absent implementation can no longer silently degrade to an unrenewed lease.
- Removed the dispatcher's no-op renewal fallback and added contract-level regression coverage for unconditional pre-publish renewal.

### PostgreSQL integration test isolation

- Moved all PostgreSQL integration suites into a dedicated Vitest project with file-level parallelism disabled. Queue claims are intentionally global across tenants and tables, so concurrent integration files could consume one another's fixtures and produce false lease/fairness failures.
- Kept unit suites parallel; only database integration files are serialized. This makes the global-claim concurrency tests deterministic without changing production claim semantics.


### Projection rebuild lease heartbeats

Projection rebuild snapshot restoration and replay-batch execution both run under bounded lease heartbeats, not only a one-time renewal before each batch. The worker renews the same fencing token at one-third of its configured lease duration while either callback remains in flight. A failed or stalled renewal marks the run as lease-lost; after the callback settles, the worker returns a retryable lease-loss result and does not record lease progress, complete the rebuild, or mark it failed under stale ownership. The projection replay transaction still independently validates the fence before committing projection/checkpoint changes. The shared heartbeat helper is exported from the server entry point for other server-side workers.


### Invitation delivery batch recovery

If a worker encounters a fatal repository or processing error, it waits for already-started workers to settle and immediately releases every claim that was never handed to a worker. Release is lease-token fenced, returns the intent to the ready queue using the database clock, clears lease metadata, and reverses the attempt increment performed during claim. This avoids delaying unrelated invitations until lease expiry or incorrectly consuming delivery attempts for work that never started. A failed release is surfaced rather than silently reported as recovered.

Intent expiry validation is performed by PostgreSQL using `clock_timestamp()`, the same clock used by claim, lease and expiry transitions. The application host clock is not authoritative for delivery lifecycle decisions. Integration coverage rejects already-expired intents at the database boundary and proves that a successfully inserted intent rolls back with its caller's invitation transaction.


### Batched invitation delivery cancellation

Organization and Workspace invitation expiry cancel and erase encrypted delivery payloads for the whole claimed batch with one transaction-bound PostgreSQL update, rather than issuing one database round trip per invitation. Organization deletion uses a tenant-scoped update that cancels all Organization delivery intents without first materializing invitation IDs or constructing a potentially large UUID array. The operation remains transaction-bound and erases encrypted payloads and lease ownership. The repository retains the single-resource cancellation path for acceptance, replacement, revocation and compatibility with custom delivery repositories.


### Secret-manager-injected keyring provider

The server adapter `createEnvironmentSecretEncryptionKeyProvider(serializedKeyring)` accepts a JSON keyring injected by the deployment secret manager. Its shape is:

```json
{
  "activeKeyId": "key-2026-12",
  "keys": {
    "key-2026-12": "<canonical 32-byte base64url key>",
    "key-2026-09": "<canonical 32-byte base64url historical key>"
  }
}
```

The provider bounds the serialized configuration to 16 KiB and at most 64 key entries, validates every key as a canonical, unpadded 256-bit base64url value, requires the active key to exist, returns independent byte copies, and exposes only the non-secret active key ID for health composition. Call `close()` after all workers have stopped to zeroize provider-owned buffers. Do not log the serialized keyring or store it in PostgreSQL. This is a secret-manager environment injection adapter, not a KMS/HSM implementation; managed remote key custody, access policy, rotation automation and retirement approval remain deployment requirements.


## HTTP invitation delivery gateway adapter

The server entry point exports `createHttpInvitationDeliveryTransport`, a provider-neutral adapter for a deployment-owned email gateway. It sends a minimal JSON payload over HTTPS with bearer authentication and the durable invitation intent ID as an idempotency key. Redirects are rejected to prevent credential forwarding. Network errors, timeouts, HTTP 408/425/429 and 5xx responses are retryable; other non-success responses are terminal. Remote plaintext HTTP endpoints are rejected (localhost is allowed for local integration). This adapter does not select or provision an email vendor: the gateway must implement idempotent acceptance and must never log invitation bearer tokens.


## Permanent secret encryption contexts and persisted envelopes

`SecretEncryptionContext.expiresAt` accepts either a canonical UTC timestamp or explicit `null`. `null` is authenticated as part of the AES-GCM associated data and means the credential has no defined expiry; it is not replaced with a synthetic far-future timestamp. The Node adapter enforces expiry only for timestamped contexts, while still requiring a valid clock for expiring credentials. This supports long-lived vault and workflow-deployment credentials without weakening tenant, purpose or resource binding.

The core contract also exports `serializeSecretCiphertextEnvelope` and `parseSecretCiphertextEnvelope` for persistence boundaries. They accept only the supported AES-256-GCM v1 envelope shape, canonical unpadded base64url fields, bounded serialized input and known key-ID syntax. Parsing returns `null` for malformed, unsupported or legacy ciphertext; it never attempts legacy decryption.


## Read-only legacy AES-GCM compatibility adapter

`createNodeLegacySecretDecryptor` accepts an injected historical 256-bit key provider and decrypts only the legacy `12-byte-IV:16-byte-tag:hex-ciphertext` representation. It supports empty plaintext ciphertexts, rejects malformed hex and authentication failures, normalizes provider errors, and never reads environment variables, encrypts new values, logs plaintext or returns cryptographic failure details. The key provider remains responsible for controlled access to the retired `ENCRYPTION_KEY`; the adapter copies and zeroizes its working key buffer. Use this adapter only as the decrypt side of a controlled migration, not as a new storage format.
