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
