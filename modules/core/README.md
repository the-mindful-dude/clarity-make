# @repo/core

Domain-neutral contracts and runtime primitives shared by Clarity product modules.

## Public entry points

- `@repo/core/client`: browser-safe result, actor/request context, event, port-token, API transport, authentication, persistence, typed event-transport, and durable outbox contracts.
- `@repo/core/server`: common contracts plus port registry, event bus factory, module registry, module runtime, and server-only technical adapters.
- `@repo/core`: browser-safe common contracts only.

## Responsibilities

Defines stable Result/error types, trusted actor/request context, typed versioned events, port tokens/registry, generic module registration, and domain-neutral transport, authentication, persistence, event-transport, and durable outbox contracts. Its server entry point adapts the technical API client, Supabase authentication/realtime, and PostgreSQL persistence packages. Provider-specific SDK details stay inside server adapters. The server-side outbox dispatcher coordinates leased records with event transport using at-least-once semantics. The PostgreSQL outbox adapter persists versioned events, uses atomic `FOR UPDATE SKIP LOCKED` claims, recovers expired leases, and fences publication/retry/dead-letter updates by the current lease token and unexpired lease. A transaction-bound adapter lets application services enqueue events through the same persistence transaction as domain writes. Callers must abort the surrounding transaction when enqueue returns a failed Result. Published events can be replayed in pages of up to 500 records using a validated opaque keyset cursor over `(published_at, id)`; the database maintains a matching B-tree index. This is a replay view over retained outbox rows, not a separately retained event store or a guarantee of exactly-once consumer processing. Database constraints enforce valid outbox state transitions. Core must remain free of product-domain policy.

## Tests

Contract tests live in `modules/core/tests/` and run in the repository Vitest modules project. PostgreSQL integration tests run when `DATABASE_URL` is available; CI provisions PostgreSQL, applies migrations, and runs them. Provider adapters use injectable interfaces so their contract tests do not require live credentials.
