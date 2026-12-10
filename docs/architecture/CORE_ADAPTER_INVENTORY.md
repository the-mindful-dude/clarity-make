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
- Has `./client` and `./server` export paths, but the root entry point combines browser/server clients, API client setup, and Supabase SDK types.
- The current server helper accepts an untyped cookie parameter and suppresses cookie-write errors.

Core adapters must import only the required explicit entry point, keep browser and server implementations separate, and expose a framework-neutral authentication port. The provider SDK types must not appear in domain-module contracts.

## Persistence

### Existing `@neuron/db`

- The root entry point exports the Drizzle client, schema, repositories, services, types, and realtime broadcast functions together.
- The database client reads `DATABASE_URL` during module initialization and creates a Postgres connection.
- The package does not currently expose a dedicated `./server` export.

Persistence adapters must remain server-only under `modules/core`. Do not import the root package from client-facing code or expose Drizzle/Postgres types through domain contracts.

## Realtime

### Existing workflow broadcast

`packages/db/src/realtime/workflowBroadcast.ts` uses the Supabase client from `@neuron/auth` and emits legacy workflow action strings with untyped payloads. This is a migration source, not the target event contract. Core realtime adapters must implement typed, versioned event transport and must not leak Supabase channel types.

## Current implementation boundary

- Implemented in this foundation slice: generic `@repo/api-client` and the core `ApiTransportPort` adapter.
- Not yet implemented: Supabase authentication adapters, Drizzle repository adapters, realtime provider adapters, and adapter contract tests for those providers.
- No application routes or UI components are switched to the new adapters yet; that migration belongs to subsequent facade work.
