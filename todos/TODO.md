# Foundation Backlog

This backlog contains only the engineering foundation required before Clarity feature development proceeds on the target architecture. It intentionally does not carry forward the legacy Runtime remediation tasks or the previous audit task IDs.

The target contracts and boundaries are defined in [Target Architecture](../docs/architecture/TARGET_ARCHITECTURE.md). Product direction is in [Vision](../docs/VISION.md).

## Rules for this backlog

- Work in small, reviewable vertical slices. Do not perform a repository-wide move in one change.
- No new product feature work begins until the foundation exit criteria are met.
- Each task must include tests, migration safety where applicable, and boundary checks.
- Do not extend the legacy Clarity Runtime or node execution model. Use it only as a temporary migration source until Neuron cutover is complete.
- Do not mark a boundary complete based on folder layout alone. Enforce it in lint/build/CI and prove it with negative tests.
- Keep old and new paths compatible only for the shortest verified migration window. Remove compatibility code after all consumers move.

## Phase 0 — Inventory and contracts

### FND-001 — Current-to-target dependency inventory

- Inventory `apps/web`, `apps/api`, and current workspace packages.
- Map routes, providers, stores, hooks, query/data access, use cases, controllers, repositories, schemas, and provider integrations to their intended owning module.
- Identify all direct workspace-package imports and all cross-domain dependencies.
- Produce one checked-in migration map under `docs/architecture/` with file/path references only where they are needed for implementation.
- Acceptance: every current business capability has one proposed owner; every package dependency has a planned core adapter; no unresolved ownership conflict is hidden in the move plan.

### FND-002 — Shared contracts and module conventions

- Define module naming, public entry-point, versioning, error/result, request-context, authorization-context, port, and event conventions.
- Define when a module needs `domain`, `application`, `queries`, `state`, and `tests`; do not create empty boilerplate directories.
- Define browser-safe and server-only export boundaries.
- Acceptance: a sample domain module passes typecheck/tests and demonstrates allowed imports; contracts are consumed through public exports only.

## Phase 1 — Establish the module skeleton and enforceable boundaries

### FND-010 — Create the modules workspace

- Establish `modules/core`, `modules/application`, and the first domain module roots under `modules/`.
- Add package/workspace manifests, TypeScript project references, export maps, build ordering, and test discovery.
- Keep product domain modules under `modules/`, never under `packages/`.
- Acceptance: a clean install can build and typecheck the skeleton; every module has an explicit public entry point; no circular dependency exists.

### FND-011 — Define core contracts and registration

- Implement stable domain-neutral contracts for IDs, results/errors, request and actor context, access decisions, ports, events, and module registration.
- Keep domain rules out of core.
- Define how modules provide and consume ports without importing peer modules.
- Acceptance: two example modules exchange a request/event through core contracts and application composition without a direct sibling import.

### FND-012 — Build replaceable package adapters in core

- Inventory current dependencies on `@neuron/*` and other workspace packages.
- Add a typed `packages/api-client` where the current API client package does not provide the required stable contract.
- Implement core adapters around API transport, authentication, persistence, realtime/event transport, and other required workspace package APIs.
- Keep browser and server adapter exports separate.
- Acceptance: only `modules/core` adapter code imports workspace packages; domain modules and apps do not.

### FND-013 — Add automated dependency-boundary checks

- Add a deterministic boundary checker to the repository's validation pipeline.
- Enforce: domain modules cannot import sibling modules; only core adapters can import workspace packages; packages cannot import modules; apps/web feature logic can only enter modules through application/web; apps/api business operations can only enter through application/api.
- Reject cross-package relative imports, server code in client bundles, circular dependencies, and private module-path imports.
- Acceptance: negative fixtures intentionally violating each rule fail CI; approved imports pass; checks run in clean checkout.

## Phase 2 — Application facades and frontend extraction

### FND-020 — Establish the web application facade

- Implement `modules/application/web` as the sole business-logic entry point for `apps/web`.
- Wire domain module public registration contracts through core ports; keep application composition free of domain rules.
- Expose typed operations, query options, event subscriptions, and commands needed by the UI.
- Acceptance: web routes/components contain presentation and interaction only; all business data and operations are obtained through application/web.

### FND-021 — Extract authentication and session ownership

- Move auth use cases, session lifecycle, permissions context, and auth-related state/query definitions into `modules/authentication`.
- Wrap current auth provider packages behind core adapters.
- Keep route guards and page rendering in the web/API shells.
- Acceptance: neither app nor another domain module imports the auth package directly; auth module tests cover session and permission behavior.

### FND-022 — Extract organization and workspace domains

- Create `modules/organization` and `modules/workspace` with isolated domain rules, membership/access contracts, query definitions, and state where needed.
- Define organization membership and workspace membership policies through core contracts.
- Keep cross-domain coordination in application composition.
- Acceptance: modules do not import each other; operations require an authenticated access context and have tenant-isolation tests.

### FND-023 — Extract projects and Assembly authoring state

- Create `modules/projects` and `modules/assemblies`.
- Move project metadata/revisions and Assembly draft operations into their owning modules.
- Keep canvas layout separate from executable Assembly semantics.
- Each module owns its TanStack Query keys/options/mutations and local state.
- Acceptance: no project or Assembly domain logic remains in apps/web providers/hooks or apps/api controllers; revision conflicts are tested.

### FND-024 — Establish capability and catalogue domains

- Create `modules/capabilities` and `modules/catalog`.
- Define versioned Capability/Assembly catalogue contracts, trust metadata, input/output schemas, and publishing boundaries.
- Keep Neuron Capability Runtime package identity distinct from a visual Capability entry.
- Acceptance: editor/application consumers use catalog contracts; no catalogue module imports an Assembly/project implementation.

## Phase 3 — API application boundary

### FND-030 — Establish the API application facade

- Implement `modules/application/api` as the application entry point for API operations.
- Move use cases, authorization decisions, persistence orchestration, and provider coordination out of `apps/api`.
- Keep `apps/api` responsible for server setup, route registration, middleware, transport validation, and response mapping.
- Acceptance: `apps/api` contains no business use cases, repository logic, or direct workspace-package imports.

### FND-031 — Extract persistence and provider adapters

- Move repository implementations behind core ports and core server adapters.
- Ensure transaction and ownership checks live at the persistence/application boundary, not duplicated in route controllers.
- Add adapter tests and tenant-consistency tests.
- Acceptance: replacing the database/auth/API-client package changes core adapters only; domain and app modules compile without vendor imports.

### FND-032 — Standardize API transport contracts

- Define versioned request/response DTOs, structured errors, pagination, idempotency, and event cursor behavior.
- Keep transport DTO mapping in the API shell and stable application contracts in core.
- Acceptance: API route tests exercise the application facade with fakes; no route imports database repositories or Neuron internals.

## Phase 4 — Neuron and event integration foundation

### FND-040 — Define the Assembly document contract

- Define a versioned Clarity Assembly draft contract and a separate editor-layout contract.
- Map typed invocations, parameters, bindings, conditions, and results to Neuron's canonical Assembly manifest.
- Record the exact Neuron compatibility/version range for each supported build.
- Acceptance: valid draft fixtures build into reproducible Neuron manifests; invalid mappings produce structured diagnostics; editor layout does not affect the build hash.

### FND-041 — Implement the Neuron core adapter

- Implement a typed core port and replaceable adapter around Neuron's supported CLI/API contracts.
- Support build, validation, registration, instance/assembly addressing, execution, event history/streaming, result retrieval, cancellation, and signal operations only where supported.
- Do not copy Neuron Go implementation code or reproduce N.O.R.E. execution semantics in Clarity.
- Acceptance: an integration test builds, registers, executes, streams, and retrieves the result of one minimal Assembly against a pinned Neuron revision.

### FND-042 — Define real-time event contracts

- Separate agent-session events, project revision/change events, and Neuron execution events.
- Define event IDs, cursors, sequence ordering, replay, reconnect, idempotency, and client projection behavior.
- Acceptance: a reconnecting client can resume from a cursor without losing or duplicating a committed project revision or execution event.

## Phase 5 — Foundation quality gates and legacy cutover

### FND-050 — Migrate module-owned query and state behavior

- Move browser server-state queries to TanStack Query definitions owned by each domain module.
- Move transient state into each module's own store; avoid cross-domain global stores and duplicated state ownership.
- Standardize query keys, cancellation, invalidation, stale-time policy, and optimistic updates per module.
- Acceptance: apps/web has no domain data hooks/store implementations; every query is owned and tested by one module.

### FND-051 — Migrate UI and API shells to the new boundaries

- Replace direct application-to-package and app-to-domain imports with the approved facades.
- Keep `apps/web` as the UI shell and `apps/api` as the HTTP shell.
- Acceptance: automated boundary checks report zero violations; feature flows continue through the facades.

### FND-052 — Retire legacy execution dependencies

- Switch project build/deploy/execute paths to the Neuron adapter.
- Remove old Runtime/node package dependencies from active app paths only after parity and migration checks pass.
- Preserve an import/compatibility tool only if a documented migration requires it; do not maintain old execution behavior.
- Acceptance: no active production path imports the old Runtime or node executor; representative legacy projects have a verified migration/export path.

### FND-053 — Foundation exit review

- Run clean-install build, typecheck, lint, tests, boundary checks, adapter contract tests, and theme/accessibility checks.
- Verify server/client package separation, tenant authorization, revision concurrency, and Neuron compatibility.
- Reconcile docs with the code and remove temporary migration adapters that are no longer needed.
- Acceptance: architecture review approves the boundary graph; all critical checks pass; only then is feature backlog creation authorized.

## Foundation exit criteria

- `apps/web` imports product behavior only from `modules/application/web`.
- `apps/api` imports application operations only from `modules/application/api`.
- Domain modules have no direct sibling-module imports.
- Only core adapters import workspace packages.
- Packages do not import modules.
- Each module owns its state and TanStack Query implementation where relevant.
- Domain data/business logic has been removed from both app shells.
- Neuron handles Assembly compilation and execution.
- Agent, GitHub, and deployment integrations have stable core ports.
- Both dark and light themes have been verified for all UI surfaces.
- Boundary rules are enforced by CI and have negative tests.

This file deliberately does not contain future product feature tickets. Once the foundation passes, create a separate feature backlog from the approved vision and architecture.