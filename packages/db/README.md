# @neuron/db

PostgreSQL database client, Drizzle schema, migrations, and persistence primitives used by server-side adapters.

## Public entry points

- \`@neuron/db\`: existing database/schema and repository surface.
- \`@neuron/db/server\`: lazy server-only postgres.js client factory.
- \`@neuron/db/schemas\`: Drizzle schema exports, including the durable event outbox table.
- \`@neuron/db/realtime\`: existing workflow broadcast integration.

## Durable event outbox

The \`event_outbox\` table stores versioned domain-event envelopes and delivery state. Migration \`0004_event_outbox\` creates the table and dispatch/lease indexes; \`0005_event_outbox_invariants\` adds database checks for status, attempts, lease ownership, publication state, and terminal failure state.

The core adapter owns SQL orchestration through the provider-neutral persistence port. Claims are atomic and use \`FOR UPDATE SKIP LOCKED\`; lease tokens fence updates from stale workers. Delivery is at-least-once, so downstream consumers must be idempotent. A database migration must be applied before enabling the dispatcher against a deployment.

## Migration validation

Run \`pnpm check-db-migrations\` from the repository root to verify sequential journal indices, migration SQL presence, PostgreSQL snapshot presence, unique snapshot IDs, and the Drizzle snapshot predecessor chain.

Run \`pnpm --filter @neuron/db db:migrate\` with \`DATABASE_URL\` configured to apply migrations.
