# @neuron/db

PostgreSQL database client, Drizzle schema, migrations, and persistence primitives used by server-side adapters.

## Public entry points

- `@neuron/db`: existing database/schema and repository surface.
- `@neuron/db/server`: lazy server-only postgres.js client factory.
- `@neuron/db/schemas`: Drizzle schema exports, including the durable event outbox and consumer checkpoint tables.
- `@neuron/db/realtime`: existing workflow broadcast integration.

## Durable event outbox

The `event_outbox` table stores versioned domain-event envelopes and delivery state. Migration `0004_event_outbox` creates the table and dispatch/lease indexes; `0005_event_outbox_invariants` adds database checks for event identity, status, attempts, lease ownership, publication state, and terminal failure state.

The core adapter owns SQL orchestration through the provider-neutral persistence port. Claims are atomic and use `FOR UPDATE SKIP LOCKED`; due-work eligibility, lease expiry, publication timestamps, and retry scheduling are based on PostgreSQL's clock rather than worker clocks. Lease tokens fence updates from stale workers. Delivery is at-least-once, so downstream consumers must be idempotent. A database migration must be applied before enabling the dispatcher against a deployment.

Migration `0006_event_outbox_published_cursor` adds the replay keyset index. Migration `0007_event_consumer_checkpoints` adds one revisioned opaque replay cursor per consumer. Checkpoint advancement uses compare-and-set to reject stale workers; use the transaction-bound core adapter to commit projection changes and checkpoint progress atomically.

## Migration validation

Run `pnpm check-db-migrations` from the repository root to verify sequential journal indices, migration SQL presence, PostgreSQL snapshot presence, unique snapshot IDs, and the Drizzle snapshot predecessor chain.

Run `pnpm --filter @neuron/db db:migrate` with `DATABASE_URL` configured to apply migrations.

## Immutable event history

Migration `0008_event_history_retention` creates `event_log` and its singleton
`event_log_retention_state`. It backfills history from existing outbox rows.
New event enqueue writes the delivery record and immutable history envelope
atomically. Event history survives outbox deletion and failed delivery attempts.

The retention watermark advances only after all rows before the requested
cutoff have been removed. Pruning is bounded and must be repeated until the
result reports `complete: true`. Event replay uses a transaction-serialized
`recorded_sequence` bigint with a unique index; `recorded_at` is retained as
event metadata and the retention cutoff. Replay cursors older than the
watermark are explicitly expired; consumers must rebuild from a fresh snapshot
instead of silently continuing with a gap.

## Organization and Workspace access

Migration `0009_organization_workspace_memberships` establishes Organization
ownership, Workspace membership, and invitation persistence. Existing users
who own Workspaces or Workflows receive a Personal Organization and Owner
membership. Existing Workspace owners receive Workspace Admin membership.
Unassigned legacy Workflows receive a dedicated Personal Workspace before
`workflows.workspace_id` becomes required.

The migration aborts if a legacy Workflow owner differs from its Workspace
owner, or if a legacy Workspace owner has no `auth.users` record. These cases
require an explicit data review; the migration does not infer cross-user access.
Workspace memberships have composite foreign keys to both the Workspace's
Organization and the matching Organization membership.

Invitation rows store SHA-256 token digests only. The database enforces normalized
email, role/status vocabulary, pending invitation uniqueness per scope, token
hash format, expiry ordering, and accepted-state consistency. Invitation
creation, token delivery, verified-email acceptance, and role-change use cases
are application responsibilities and are not performed by the migration.

 
## Organization identity projection

Migration `0014_organization_user_profile_projection` creates a server-only profile read model synchronized from Supabase Auth. The trigger tracks provider email confirmation and the user metadata fields used for display name and avatar. Email addresses are normalized and are exposed by the application directory only to Organization Owners/Admins when confirmed. The profile table enables row-level security with no client policies; direct browser access is not part of this contract. Identity deletion cascades to the projection.


## Organization profile avatar projection

Migration `0015_organization_profile_avatar_fallback` validates the provider's `avatar_url` and `picture` candidates independently. An unsafe or blank preferred URL no longer masks a valid HTTPS/HTTP fallback. The migration replaces the auth-user projection trigger and repairs existing projected avatar values without changing provider metadata or email-verification semantics.


## Invitation delivery tenant scheduling

Migration `0016_invitation_delivery_tenant_fairness` adds the durable tenant
service-position table used by the core invitation-delivery claim adapter.
Rows are created lazily for tenants with due work; scheduler updates are part
of the same transaction as intent leasing. A database sequence assigns a
strictly increasing service order, avoiding timestamp ties under rapid worker
claims; timestamps remain diagnostic metadata. Sequence gaps after rollback
are harmless. The table stores only tenant UUIDs and scheduling metadata, not
invitation or recipient data.
