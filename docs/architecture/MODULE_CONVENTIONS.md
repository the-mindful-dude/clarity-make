# Module Conventions

This document defines implementation conventions for product modules under `modules/`. Dependency direction remains defined in [Target Architecture](TARGET_ARCHITECTURE.md).

## Package identity and location

- Product modules live at `modules/<module-name>/`; reusable technical/provider packages live under `packages/`.
- Each module is an independent pnpm workspace package named `@repo/<module-name>`.
- Do not introduce `@clarity/*` names.
- Every module exposes `.`, `./client`, and `./server`. Application composition additionally exposes `./web` and `./api`.
- Cross-module imports use package export paths. Relative imports may only cross files inside the same package.

## Dependency direction

- `modules/core` owns domain-neutral contracts, port tokens/registries, event contracts, and generic module registration.
- Domain modules may depend on `@repo/core`, but never on sibling domain modules or technical workspace packages.
- `modules/application` is the composition root. It may depend on public domain-module exports and core contracts to wire implementations.
- Apps consume only `@repo/application/web` or `@repo/application/api`.
- Packages never import modules.

## Public exports and runtime separation

- `./client` is browser-safe and must not re-export server adapters, database clients, provider SDKs, or Node-only APIs.
- `./server` may expose registration functions and server-side adapters.
- Keep application `./web` and `./api` facades separate.
- Export stable contracts and deliberate entry points only; do not expose internal implementation files.

## Internal structure

Create directories only when needed: `domain/` for invariants, `application/` for use cases, `queries/` for module-owned TanStack Query behavior, `state/` for transient state, `contracts/` for public contracts, and `tests/` for tests. A module does not need every directory; avoid empty scaffolding.

## Shared contracts

- Use `Result<T, E>` for expected success/failure outcomes and structured errors with stable `code`, safe `message`, and explicit `retryable` metadata.
- Carry request correlation through `RequestContext` and trusted actor identity through `ActorContext`.
- Define ports with typed tokens and resolve them through the core port registry.
- Define events with a stable versioned type, event ID, occurrence timestamp, correlation ID, and typed payload.
- Module descriptors declare an ID/version and register through the core `ModuleRegistrationContext`.
- Application composition registers modules in deterministic order. Modules communicate through core ports/events, not sibling imports or shared mutable globals.

## Testing

Keep deterministic unit/contract tests under `modules/<name>/tests/`. Test duplicate registration, missing port resolution, event delivery/unsubscription, and application composition. Use fakes for provider-backed ports; module contract tests must not require live credentials.

## Boundary enforcement in CI

CI runs two complementary checks:

- `pnpm check-boundaries` enforces module package names, per-module README and public exports, sibling-domain isolation, provider-package isolation, private module-path restrictions, and application facade import restrictions. Its negative fixtures prove that representative forbidden import forms are rejected.
- `node scripts/check-module-graphs.mjs` parses statically declared TypeScript/JavaScript imports and re-exports, literal dynamic imports and literal `require` calls. It resolves relative paths across workspace package roots, rejects cross-package relative source imports, detects module file/package cycles, and follows runtime imports reachable from each module's `src/client.ts` entry point to reject server-only workspace dependencies.

These checks are static analysis. They do not prove the safety of arbitrary computed imports or inspect the final framework-generated browser chunks. Generated-bundle/browser-bundler verification remains a separate release-quality task; do not infer completion from a successful static graph check alone.
