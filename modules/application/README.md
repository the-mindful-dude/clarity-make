# @repo/application

The only composition root for product domain modules and the stable app-facing facade.

## Public entry points

- `@repo/application/web`: browser-safe facade contract for the Next.js shell.
- `@repo/application/api`: server-side composition factory and API application contract.
- `@repo/application/client`: browser-safe facade contract.
- `@repo/application/server`: server-side facade and composition factory.
- `@repo/application`: browser-safe common facade types only.

## Responsibilities

Registers public domain module descriptors through `@repo/core`, binds injected authentication, persistence, project-access and workspace-access ports, bridges the generic actor-context-established event, and exposes the web/API application facades without provider implementation details. Application composition owns wiring, not domain policy. Domain modules do not import one another.

## API membership and invitation operations

The server-only API facade authenticates Organization and Workspace commands and resolves management roles from persisted membership. Invitation acceptance derives identity and verified email exclusively from provider-verified claims. Existing issuance returns its bearer token once to the trusted caller; tokens must never be logged or written to audit events.

## Scheduled invitation expiry maintenance

The server-only API exposes a bounded PostgreSQL expiry worker. It processes Organization and Workspace batches sequentially and uses database-clock expiry and `FOR UPDATE SKIP LOCKED`. Scheduler invocation, authentication and alerting remain deployment responsibilities.

## Encrypted invitation delivery foundation

Organization and Workspace invitation services encrypt `{ recipientEmail, invitationToken }` with purpose `invitation-delivery`, tenant ID, resource type `organization-invitation` or `workspace-invitation`, invitation ID and exact invitation expiry whenever `invitationDeliveryEncryption` is configured in API composition. Each domain repository inserts the ciphertext intent using the same `PersistenceSession` that creates the invitation and audit records. Replacement, revocation, acceptance and expiry cancel queued or leased intents in their respective domain transactions. With encryption configured, issuance receipts omit the bearer token and return `deliveryQueued: true`; without it, the legacy trusted-caller receipt includes the token and no delivery intent is created. The PostgreSQL integration suite exercises the Organization service through real AES-256-GCM encryption, database persistence, authenticated decryption and a real PostgreSQL lease/dispatcher cycle into an idempotent transport, including the token-hash match, plaintext exclusion from delivery storage and audit events, and ciphertext erasure after delivery. `createPostgresInvitationDeliveryWorker` composes the persistence repository, encryption provider and idempotent transport; its supervisor and aggregate health reader are also exported. The health reader exposes counts and intent-age measurements without recipient, token or tenant data. No default mail provider, KMS/HSM vendor or scheduler is selected; deployment must provide these dependencies before enabling automated delivery.

## Tests

API composition and domain tests cover persisted-role authorization, membership changes, invitation lifecycle, provider-verified acceptance and tenant isolation. Core delivery tests cover delivery, bounded concurrent processing, retry, terminal failure, malformed payloads, lease recovery, cancellation and lease fencing.


## Durable event-outbox worker

The server-only application maintenance facade exposes `createPostgresEventOutboxWorker`. It composes the PostgreSQL outbox adapter with the core bounded-concurrency dispatcher and an injected event transport and channel resolver. Deployment code explicitly invokes `dispatchBatch`; scheduler cadence, process supervision, transport credentials and authorization of channel routing remain deployment responsibilities. The PostgreSQL adapter renews the active lease with its fencing token immediately before publish. Delivery remains at-least-once, so downstream consumers must be idempotent.


## Event-history retention maintenance

The server-only maintenance facade exposes `createPostgresEventHistoryRetentionMaintenance`. Deployment code supplies an explicit cutoff and invokes `run`; the worker drains bounded PostgreSQL prune batches up to a configurable per-invocation budget. It stops on completion, zero progress (including rows temporarily skipped by concurrent pruning), or the batch budget, and reports whether the cutoff is fully processed. Cutoff policy, scheduling, monitoring and alerting remain deployment-owned. Retention pruning invalidates consumer cursors older than the persisted watermark; consumers must recover from an independently managed projection snapshot before pruning data they still require.


## Resumable projection rebuild maintenance

The server-only maintenance facade exposes `createPostgresEventConsumerRebuildWorker`. It composes PostgreSQL checkpoint, snapshot, history and rebuild-lease adapters with the core bounded worker. The application supplies projection replacement and event application callbacks; both execute inside the transaction that advances the checkpoint. Replay transactions verify the active lease token and database-clock expiry before projection writes. Deployments own invocation cadence, process supervision, schema-version rollout and alert routing. An aggregate-only health reader reports lifecycle counts, expired leases, work ages and replay counters without exposing consumer identifiers, cursors or fencing tokens.


## Bounded Organization discovery

The additive `GET /api/v1/organizations/page` endpoint provides keyset-paginated discovery while retaining the existing list contract. It accepts an optional literal, case-insensitive Organization-name substring filter; `%` and `_` are treated as ordinary characters rather than SQL wildcard syntax. Pages are scoped to the authenticated actor's persisted memberships, ordered by immutable Organization UUID, and use a validated opaque cursor with one-row lookahead. Page sizes default to 50 and are capped at 100. UUID ordering avoids cursor drift when Organization names or personal flags change between requests.

## Organization read operations

The API application now exposes authenticated Organization discovery and directory reads. Organization discovery is scoped by the authenticated actor's persisted membership. Directory reads return the Organization name, personal-Organization flag, member IDs/roles/join timestamps, and pending invitation metadata for Owners/Admins only. Ordinary Members receive the member directory but never pending invitation email addresses. Member and invitation collections use independent keyset cursors (default 50, maximum 100 per page); responses expose the next cursor only when another page exists. Member cursors use immutable membership creation timestamp and user ID; invitation cursors use creation timestamp and invitation ID. Filtered cursors also bind to the normalized literal search and role filters, and are rejected before authentication or database access if a subsequent request changes those filters; legacy cursors remain valid for unfiltered reads. This avoids deep-offset scans, prevents inserts before the current position from shifting subsequent pages, and prevents clients from mixing distinct result sets. Cursors are bounded and validated before querying. The two collections can be paged independently without exposing invitation data to ordinary Members. The underlying auth schema stores only user IDs, so human-readable member names and email addresses are not fabricated; those require a deliberate profile/identity projection.


## Organization HTTP integration

The API application is composed once during API process startup and exposed through the Organization router at `/api/v1/organizations`. The router delegates discovery, directory reads, membership role changes/removals, ownership transfer, invitation issue/revoke and verified-email invitation acceptance to this facade. It accepts bearer credentials only; actor IDs and authorization roles are never accepted as trusted identity inputs. Request payloads are strict-schema validated before invoking application operations.


## Production API composition

`createDefaultApiApplication` is the production server composition entry point. It creates the PostgreSQL persistence adapter, Supabase token verifier and PostgreSQL Workspace access adapter inside the application module, then delegates to `createApiApplication`. HTTP applications should import this factory from `@repo/application/api` and must not compose domain or infrastructure adapters directly.


## Organization settings mutation

The API application supports Organization name changes for persisted Owners and Admins. The operation validates the name and optimistic-concurrency timestamp, checks the Organization settings authorization policy, updates the row and appends a versioned `organization.metadata-updated.v1` event in the same PostgreSQL transaction. Stale writes return a conflict and an audit enqueue failure rolls back the metadata change.

 
## Organization directory pagination

Organization member and pending-invitation collections are independently keyset-paginated with bounded page sizes and one-row lookahead. PostgreSQL cursor indexes match the exact ordering and tenant predicates: `(organization_id, created_at, user_id)` for members and a pending-only `(organization_id, created_at DESC, id)` index for invitations. Every page re-resolves the actor's persisted Organization membership; invitation reads remain restricted to Owners/Admins.

 
## Organization member identity projection

Directory member rows may include provider-synchronized display names and avatar URLs. The application returns email only to Organization Owners/Admins and only when the Supabase Auth email is confirmed. Missing profile fields remain absent rather than being inferred. Profile reads are batched for the current member page and use the persisted membership role already resolved for the request.

 
## Organization lifecycle operations

The authenticated API facade creates non-personal Organizations with an atomic initial Owner membership and organization.created.v1 audit event. It also exposes Owner-only deletion with a persisted Owner recheck under a parent-row lock. Personal Organizations cannot be deleted, and deletion is blocked while any Workspace remains attached. Successful deletion and organization.deleted.v1 audit persistence share one transaction. These operations are server-side only; no UI/theme changes are included.

 
### PostgreSQL lifecycle verification

The application PostgreSQL integration suite exercises the complete Organization lifecycle through the real application facade and persistence adapter. It verifies initial Owner creation, durable creation/deletion events, rejection while a Workspace remains, and dependency-ordered cleanup of invitation and membership rows before parent deletion. The application deletes invitation records before memberships because invitation inviter references use restrictive foreign keys; both cleanup steps and the parent deletion remain inside the same transaction.


### Transactional Organization settings authorization

Organization metadata updates lock the Organization row, then lock and revalidate the actor's persisted membership before writing. Only a currently persisted Owner or Admin can rename the Organization. The compare-and-swap timestamp and audit event remain in the same transaction; a stale access snapshot cannot authorize a rename after the actor's role has changed.

### Organization deletion and invitation delivery cleanup

Organization deletion cancels outstanding delivery intents for every invitation in the same PostgreSQL transaction before removing invitation and membership dependencies. Cancellation clears encrypted recipient/token payloads and invalidates active lease tokens so workers cannot claim or complete the deleted invitation.

## Consolidated operational health

The server-only maintenance facade exposes `createOperationalHealthReader`, which combines the existing aggregate-only PostgreSQL readers for event outbox delivery, invitation delivery and projection rebuilds. The reader samples all three subsystems concurrently, applies configurable backlog/processing/rebuild age thresholds, and returns subsystem-scoped warning/critical signals with a single sample timestamp. It fails closed with a stable error if any source is unavailable, rather than presenting a partial snapshot as healthy. The result contains aggregate counts and ages only; it does not expose tenant IDs, event payloads, invitation credentials, consumer IDs, replay cursors or lease tokens. Deployments remain responsible for authenticating the operational endpoint and routing alerts.


## Supervised maintenance workers

The server-only maintenance facade provides `createWorkerSupervisor` and worker-specific supervisors for event outbox dispatch, invitation delivery and projection rebuild. A supervisor serializes bounded invocations, polls after successful work, applies capped exponential backoff to retryable failures, and halts on non-retryable configuration/domain failures. `stop()` prevents subsequent batches and waits for an in-flight batch to settle; it does not abort provider or database operations. The supervisor exposes a sanitized lifecycle snapshot (state, consecutive failures, timestamps and stable error code). Deployments still own process hosting, signal wiring, durable scheduling, credentials and alert routing. Multiple replicas remain safe only because the underlying workers retain their database lease/fencing semantics.


## Complete supervised maintenance coverage

The application maintenance facade also exports `createInvitationExpiryWorkerSupervisor` and `createEventHistoryRetentionWorkerSupervisor`. These wrap the existing bounded Organization/Workspace expiry and event-history pruning operations in the same serialized lifecycle, retry/backoff and graceful-stop contract as outbox, delivery and projection rebuild workers. Retention supervision requires an explicit cutoff on construction; deployments must choose and persist their retention policy rather than deriving a destructive cutoff from an implicit process clock. The supervisor reports incomplete retention passes as successful bounded progress; the next poll continues from the database durable retention watermark.


## Coordinated worker process lifecycle

`createWorkerSupervisorGroup` composes named worker supervisors into one process-local lifecycle. `start()` starts each configured worker once, `stop()` requests graceful shutdown of all workers and waits for their active batches to settle, and `getSnapshot()` returns each worker lifecycle without exposing worker payloads or credentials. The group is restartable after shutdown. It deliberately does not register Node.js signal handlers or start itself during module import; the deployment entry point owns SIGTERM/SIGINT wiring and must call `stop()` before closing shared database/provider resources.


## Owned API infrastructure lifecycle

`createDefaultApiApplicationRuntime` awaits asynchronous domain-module registration before returning `{ application, close }`. The runtime owns the PostgreSQL pool and exposes an idempotent close operation. If any asynchronous registration step fails, composition closes the owned pool before propagating the original error. The API process must stop accepting/drain HTTP requests before calling `close`, so in-flight handlers cannot race a closed pool. The older `createDefaultApiApplication` remains as an application-only compatibility facade and also awaits full composition; long-lived processes should use the runtime factory and dispose it explicitly.

 
## Worker supervisor groups

`createWorkerSupervisorGroup` coordinates named worker lifecycles without taking ownership of OS signals. Startup is all-or-rollback: if a worker throws synchronously while starting, already-started workers are stopped and the group reports failure. Shutdown attempts every started worker, waits for their lifecycle promises, and aggregates stop failures instead of hiding them. A worker that enters a terminal failed state is reflected in the group status. A cleanly stopped group can be started again.


## Transactionally consistent Organization directory reads

Directory loading acquires the Organization parent row with `FOR KEY SHARE` and the requesting actor's persisted membership with `FOR SHARE` before reading member pages, profile projections or pending invitations. The locks remain held for the complete read transaction, serializing deletion and membership-role changes against the page response. The actor role is revalidated against the earlier authenticated access resolution; a changed or removed role fails closed instead of using stale email visibility. Member search accepts the provider's full 320-character email bound while ordinary Members' SQL still contains no email-column reference.


## Maintenance process resource ownership

The server-only maintenance facade exposes `createMaintenanceProcessRuntime` to coordinate named worker supervisors with shared infrastructure disposal. It starts each worker once, requests all workers to stop together, waits for worker lifecycle settlement, and only then invokes the injected resource disposer (for example, the owned PostgreSQL pool's `close` function). Shutdown failures from workers and infrastructure are aggregated rather than masking one another. The runtime is intentionally independent of Node signal APIs: executable entrypoints own SIGTERM/SIGINT registration, exit codes, provider credentials and worker construction. It cannot be restarted after resource disposal.


## Maintenance startup failure semantics

A synchronous worker startup exception is propagated to the process entrypoint. The supervisor group immediately schedules rollback for workers that already started; the process runtime joins that rollback and then disposes shared infrastructure. The startup exception remains represented in the group shutdown aggregate, so startup failure cannot be mistaken for a healthy running process.


## Maintenance process fail-fast behavior

A supervised worker entering a terminal failed state invalidates the maintenance process: the worker group requests shutdown of every peer, waits for all worker lifecycles to settle, and notifies the process runtime. The process runtime then disposes shared infrastructure through its idempotent shutdown path. Shutdown and disposal failures remain observable as aggregated errors; no worker is silently restarted after process-level disposal.


## Maintenance process fail-fast behavior

A supervised worker entering a terminal failed state invalidates the maintenance process: the worker group requests shutdown of every peer, waits for all worker lifecycles to settle, and notifies the process runtime. The process runtime then disposes shared infrastructure through its idempotent shutdown path. Terminal worker health remains visible in the process snapshot but does not make otherwise successful cleanup reject; actual worker-stop and infrastructure-disposal failures remain observable as aggregated errors.


## Organization and Workspace membership concurrency

Organization membership removal and Workspace membership mutations share a PostgreSQL parent-lock hierarchy. Organization removal takes an exclusive lock on the Organization row before checking affected Workspaces and deleting the membership; Workspace membership mutations acquire a compatible Organization lock before locking the Workspace and changing child memberships. This ordering serializes a removal cascade against a concurrent Workspace Admin promotion or demotion, so the final-Admin check observes the committed membership state rather than racing a stale snapshot. The application PostgreSQL integration suite exercises both lock-winner orders with the real Organization and Workspace repositories in one database. If promotion wins, removal observes the replacement and succeeds; if removal wins, the final-Admin guard rejects the cascade without deleting the Organization membership or emitting a removal event, and the queued promotion proceeds afterward. The tests verify resulting Admin membership and transactional audit counts. Fixture teardown removes the dependent Workspace before deleting its Organization and waits for in-flight operations before cleanup.


## Organization discovery cursor consistency

Organization discovery continuation cursors carry the normalized literal search filter used to produce the page. Reusing a cursor with a different filter is rejected before authentication or database access, preventing a client from silently mixing result sets or skipping rows after changing its search term. Cursors issued before search support remain accepted for unfiltered requests only.

## Organization HTTP-to-PostgreSQL tenant boundary

The API package integration suite mounts the production Organization Express router over the composed application and a real PostgreSQL persistence adapter. It verifies authenticated access to the caller's Organization, membership-scoped discovery, and HTTP denial for cross-tenant directory reads, metadata updates, invitation issuance, membership role changes/removal, ownership transfer and deletion. It also checks missing bearer credentials and re-reads tenant rows, memberships and invitations to prove denied requests leave persisted state unchanged. The suite is skipped when `DATABASE_URL` is not configured; CI must provide its PostgreSQL service for this coverage to execute.


## Invitation encryption-key retirement assessment

The maintenance facade exports `assessPostgresInvitationDeliveryKeyRetirement` for a key-targeted, fail-closed assessment before an operator retires an invitation-delivery encryption key. It counts references to the requested key across every retained delivery-intent state (including terminal rows), and separately blocks on live pending/leased rows whose envelope key cannot be decoded. It also requires an explicit deployment attestation that every delivery consumer has drained and a drain timestamp; the configured grace interval must have elapsed after that timestamp. The result exposes only counts, remaining grace and stable blocker codes, never the requested key ID.

This is intentionally not an automatic deletion or global key-retirement command. The attestation must cover API replicas, maintenance processes and external dispatchers. The query covers only invitation-delivery storage: other encrypted domains, secret-manager/KMS replicas, snapshots and backups must be inventoried independently. Keep the historical key available until every relevant system has independently cleared its references and retention obligations.


The retirement assessment also treats structurally malformed live ciphertext as unknown, not merely envelopes with a missing key ID. It verifies the envelope object, format version, key ID, algorithm, nonce, authentication tag and ciphertext fields before allowing the unknown-envelope count to clear. Legacy JSONB string envelopes are decoded only when their contents are valid JSON; malformed or incomplete live envelopes remain blockers.

The live-envelope validation matches the current Node AES-256-GCM envelope contract: algorithm identifier, 12-byte nonce and 16-byte authentication tag base64url lengths, and base64url ciphertext syntax. Empty ciphertext remains valid because encrypting an empty plaintext is supported.


## Legacy secret-storage inventory and key-domain boundaries

The server-only maintenance facade exposes `createPostgresLegacySecretEncryptionStorageInventory`. It inventories the two known database consumers of the legacy `ENCRYPTION_KEY` helper: non-empty `secrets.content` values and `deployed_workflows.secret_key` values. It classifies values matching the legacy hexadecimal `iv:tag:ciphertext` representation, separately counts the `nrn_live_`-prefixed opaque vault values, and reports all remaining non-empty values as unclassified. The legacy format carries no key ID, so counts are record references, not attributable references to a particular key version.

This inventory is deliberately scoped to those known database tables. It does not inspect database snapshots, WAL archives, backups, replicas, exported data, logs, external workflow runtimes or other deployment systems. It always reports `globalRetirementApproved: false`; it is not a key-retirement gate and must never be treated as evidence that any key can be destroyed. The versioned invitation-delivery keyring and legacy `ENCRYPTION_KEY` are separate key domains and must be inventoried and rotated independently.


## Legacy encryption visibility in operational health

The consolidated PostgreSQL operational-health reader now includes the legacy `secrets.content` and `deployed_workflows.secret_key` inventory. Remaining legacy-format ciphertext raises a warning signal; unclassified stored values raise a critical signal. The endpoint returns aggregate record counts only and fails closed if any configured health source cannot be read. The `nrn_live_` opaque vault credential count remains separate because those values are not assumed to be ciphertext.

This health view covers the two known database tables only. It does not establish that backups, WAL, replicas, exports, external workflow runtimes or other copies have been migrated, and it never authorizes legacy key retirement.
