# Core Adapter Inventory

This inventory records the current technical packages that the core adapter layer must isolate. It is based on the checked-in package manifests and entry-point implementations.

## API transport

### Existing `@neuron/client`

- Exposes only a root entry point; it has no explicit browser/server export map or package README.
- Its API groups cover legacy workflows, workspaces, executions, secrets, and workflow templates.
- It reads `NEXT_PUBLIC_API_ENDPOINT` at module load and requires callers to pass raw access-token strings to each method.
- Several payloads are typed as `any`; the package depends on `@neuron/shared` and its workflow-oriented contracts.

This is not a suitable domain-neutral application transport contract for the target module architecture. The foundation therefore introduces `@repo/api-client` as a generic HTTP transport package and wraps it behind `ApiTransportPort` in `modules/core`. Existing `@neuron/client` remains a legacy migration source until its consumers are migrated.

## Authentication

### Existing `@neuron/auth`

- Uses Supabase SSR and Supabase JS.
- Has explicit `./client` and `./server` export paths, but the root entry point combines browser/server clients, API client setup, and Supabase SDK types.
- The current server cookie helper still accepts an untyped cookie parameter. Its cookie-write catch now documents that some server-side rendering contexts expose read-only cookie stores.
- The server entry point now exposes a stateless Supabase API-client factory. It is initialized only when called, avoiding provider environment access during module import.

### Implemented core adapter

`modules/core/src/adapters/supabase-authentication.ts` implements the provider-neutral authentication adapter contract using `@neuron/auth/server`.

- Verifies bearer access tokens through Supabase `auth.getUser`; it does not decode JWTs locally or trust client-supplied identity metadata.
- Maps only the provider-verified user ID and request correlation ID into `ActorContext`. Organization/workspace claims are intentionally not inferred until their trusted claim contract is defined.
- Normalizes missing credentials, invalid credentials, and provider outages into safe `ApplicationError` values; unexpected provider failures are retryable.
- Accepts an injectable verifier for deterministic contract tests. The concrete Supabase client is created only when the adapter factory is invoked.
- Provider SDK types do not enter `modules/authentication` or application-facing contracts.

## Persistence

### Existing `@neuron/db`

- The root entry point exports the Drizzle client, schema, repositories, services, and realtime broadcasters together. Importing the root still initializes the Drizzle/Postgres client and reads `DATABASE_URL`.
- The package now exposes a lazy `./server` entry point with `createDatabaseClient`; importing it does not read environment variables or open a connection.
- The package also exposes `./realtime` for the legacy workflow broadcast functions. This is a deliberate public subpath so consumers and tests do not reach into private source files.

Persistence adapters must remain server-only under `modules/core`. Do not import the root package from client-facing code or expose Drizzle/Postgres types through domain contracts. A concrete repository adapter is deferred until the owning module's aggregate and authorization contracts are defined; wrapping legacy repository functions now would freeze workflow/workspace semantics into core.

### Implemented core persistence adapter

`modules/core/src/adapters/postgres-persistence.ts` implements the provider-neutral `PersistencePort` using the legacy `@neuron/db/server` client factory.

- Exposes parameterized SQL statements with separate values; the adapter forwards parameters to postgres.js `unsafe` rather than interpolating them into SQL text.
- Supports transaction-scoped query execution through postgres.js `begin`.
- Returns safe structured failures and does not expose database exception messages or connection details.
- Allows error classification to be injected so applications can distinguish retryable infrastructure failures from constraint/validation failures.
- The database client factory is lazy and available only through the server export. The existing Drizzle singleton remains compatible and now uses the same factory.
- The legacy `workflowBroadcast` functions are available through the package's `./realtime` export rather than requiring relative imports into `src/realtime`.

This is a low-level technical persistence port only. It intentionally does not adapt legacy workflow/workspace repositories or define project-domain tables/authorization semantics.

## Realtime

### Existing workflow broadcast

`packages/db/src/realtime/workflowBroadcast.ts` uses the Supabase client from `@neuron/auth` and emits legacy workflow action strings with untyped payloads. This is a migration source, not the target event contract. Core realtime adapters must implement typed, versioned event transport and must not leak Supabase channel types.

### Implemented core realtime adapter

`modules/core/src/adapters/supabase-event-transport.ts` bridges typed, versioned `DomainEvent` values to Supabase broadcast channels.

- Publishes the complete event envelope and uses the event type as the broadcast event key.
- Subscriptions validate the event envelope before invoking typed handlers.
- Subscription lifecycle is explicit: callers receive an unsubscribe function only after Supabase confirms the subscription.
- Send/subscription failures are normalized into safe errors with retryability metadata; database/provider details are not exposed.
- Async handler failures can be observed through an injected error reporter.
- Uses the scoped server-side Supabase client factory; it does not import the legacy global `@neuron/auth` client.

This adapter provides broadcast transport only. It does not claim durable delivery, replay, ordering, or exactly-once semantics. A separate core outbox port and dispatcher now define leased, retryable at-least-once delivery orchestration; a PostgreSQL event-outbox schema and migration are now checked in; the persistence-backed storage adapter and a real database migration run are still required before durable delivery is available.

## Current implementation boundary

- Implemented: generic `@repo/api-client` and the core `ApiTransportPort` adapter.
- Implemented: a server-only Supabase access-token authentication adapter and injectable verifier contract tests.
- Implemented: a low-level PostgreSQL query/transaction adapter behind a provider-neutral persistence port, with parameter forwarding, transaction-scope, and safe-error contract tests. This is not a domain repository adapter.
- Implemented: a Supabase broadcast adapter for typed versioned core events, including publish, subscription lifecycle, payload validation, safe failure mapping, and contract tests.
- Implemented: provider-neutral event outbox contract and server-side dispatcher with lease ownership, acknowledgement, retry scheduling, terminal failure handling, and contract tests. The dispatcher is storage-agnostic and documents at-least-once delivery; it does not itself persist events.
- Implemented: PostgreSQL `event_outbox` Drizzle schema and `0004_event_outbox` migration with dispatch/lease indexes. The previously journaled `0003_workflow_template_workspace_scope` snapshot was missing; its snapshot has been restored so the Drizzle metadata chain is continuous.
- Implemented: `scripts/check-db-migrations.mjs` validates sequential journal indices, matching SQL migration files, PostgreSQL snapshot files, unique snapshot IDs, and the complete `prevId` chain; it is wired into CI through `pnpm check-db-migrations`.
- Not yet implemented: persistence-backed PostgreSQL outbox operations (idempotent enqueue, atomic `SKIP LOCKED` claim, lease-token guarded updates), a real database migration run, replay cursor APIs, domain-owned Drizzle repository adapters, and cross-provider realtime adapters.
- No application routes or UI components are switched to the new adapters yet; that migration belongs to subsequent facade work.
