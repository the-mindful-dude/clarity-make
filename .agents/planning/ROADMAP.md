# Engineering Roadmap

This backlog contains only the engineering foundation required before Clarity feature development proceeds on the target architecture. It intentionally does not carry forward the legacy Runtime remediation tasks or the previous audit task IDs.

The target contracts and boundaries are defined in [Target Architecture](../../docs/architecture/TARGET_ARCHITECTURE.md). The baseline ownership/dependency inventory is maintained as agent context in [.agents/context/CURRENT_TO_TARGET_MAP.md](../context/CURRENT_TO_TARGET_MAP.md). Product direction is in [Vision](../../docs/VISION.md).

## Rules for this backlog

- Work in small, reviewable vertical slices. Do not perform a repository-wide move in one change.
- No new product feature work begins until the foundation exit criteria are met.
- Each task must include tests, migration safety where applicable, and boundary checks.
- Do not extend the legacy Clarity Runtime or node execution model. Use it only as a temporary migration source until Neuron cutover is complete.
- Do not implement nested Assembly/subassembly behavior, compile-time expansion, flattening, or emulation before Neuron provides native nested-Assembly support.
- Do not mark a boundary complete based on folder layout alone. Enforce it in lint/build/CI and prove it with negative tests.
- Keep old and new paths compatible only for the shortest verified migration window. Remove compatibility code after all consumers move.

## Execution order and dependency policy

- Complete phases in ascending order. A task may start only when every listed dependency is complete.
- Tasks within a phase may run in parallel only when their write scopes are disjoint and their dependencies are satisfied.
- The application composition root, shared contracts, workspace manifests, schema barrels, root configuration, and migrations each have one mutating owner at a time.
- A checkbox is complete only when its evidence exists in the repository and the required verification has actually run. A written plan or directory structure alone is not completion.
- Status is tracked per task; acceptance checkboxes remain unchecked until verified, even when implementation work has started.

## Phase 0 — Inventory and contracts

### FND-001 — Current-to-target dependency inventory

- **Status:** Complete — initial baseline inventory only
- **Depends on:** None.


- [x] Inventory `apps/web`, `apps/api`, and current workspace packages.
- [x] Map routes, providers, stores, hooks, query/data access, use cases, controllers, repositories, schemas, and provider integrations to their intended owning module.
- [x] Identify all direct workspace-package imports and all cross-domain dependencies.
- [x] Produce one checked-in migration map under `.agents/context/` with file/path references only where they are needed for implementation.
- [x] **Acceptance:** every current business capability has one proposed owner
- [x] **Acceptance:** every package dependency has a planned core adapter
- [x] **Acceptance:** no unresolved ownership conflict is hidden in the move plan.

### FND-002 — Shared contracts and module conventions

- **Status:** Complete — fixture typecheck and contract tests pass in CI
- **Depends on:** FND-001.

- [x] Define module naming, public entry-point, versioning, error/result, request-context, authorization-context, port, and event conventions.
- [x] Define when a module needs `domain`, `application`, `queries`, `state`, and `tests`; do not create empty boilerplate directories.
- [x] Define browser-safe and server-only export boundaries.
- [x] **Acceptance:** a sample domain module passes typecheck/tests and demonstrates allowed imports (generic public-contract fixture: typecheck passed; 7 tests passed in CI)
- [x] **Acceptance:** contracts are consumed through public exports only (fixture imports its declared root and server subpath).

## Phase 1 — Establish the module skeleton and enforceable boundaries

**Entry requirement:** FND-002 is complete. Establish contracts before creating the module workspace; boundary enforcement follows the skeleton and core contracts.

### FND-010 — Create the modules workspace

- **Status:** Complete — workspace, package build graph, and clean CI verification are in place
- **Depends on:** FND-002.

- [x] Establish `modules/core`, `modules/application`, and the first domain module roots under `modules/`.
- [x] Add package/workspace manifests, TypeScript project references, export maps, build ordering, and test discovery.
- [x] Keep product domain modules under `modules/`, never under `packages/`.
- [x] **Acceptance:** a clean frozen install can build and typecheck the workspace (CI passed)
- [x] **Acceptance:** every module has root, `./client`, and `./server` public exports backed by built entry files
- [x] **Acceptance:** every module has a README documenting its purpose and public surface
- [x] **Acceptance:** no circular module dependency exists (architecture checker passed)

### FND-011 — Define core contracts and registration

- **Status:** Complete — core contracts and application composition are typechecked, built, and tested
- **Depends on:** FND-010.

- [x] Implement stable domain-neutral contracts for IDs, results/errors, request and actor context, access decisions, ports, events, and module registration.
- [x] Keep domain rules out of core.
- [x] Define the public module-registration descriptor/function contract and how application composition registers modules through the generic registry owned by `modules/core`.
- [x] Define how modules provide and consume ports without importing peer modules.
- [x] **Acceptance:** two independent example modules exchange a versioned event through core contracts via application composition without a direct sibling import (tests passed)

### FND-012 — Build replaceable core infrastructure adapters

- **Status:** Complete — authentication, HTTP API transport, and realtime adapters are implemented behind core-owned ports and verified in CI. Persistence is sequenced after the tenant/project data model is established; see FND-031 and [the persistence adapter gate](../context/PERSISTENCE-ADAPTER-GATE.md).
- **Depends on:** FND-011.

- [x] Inventory current dependencies on `@repo/*` and other workspace packages.
- [x] Provide a stable typed API transport contract. A separate `packages/api-client` package is not needed: `@repo/core` now owns the vendor-neutral `ApiTransport` port and Fetch adapter.
- [x] Implement core adapter for remotely verifying Supabase access tokens through a vendor-neutral authentication port.
- [x] Implement browser-safe HTTP transport and Supabase realtime adapters behind core-owned ports, with stable transport errors and client/server entry points.
- [x] Keep authentication and server-side Supabase bindings behind the explicit server export; keep browser-safe transport adapters behind the client export.
- [x] **Acceptance:** domain modules do not import workspace packages; package-backed module integrations are isolated in core adapters.

Persistence is intentionally not implemented against the legacy schema in this stage. The current schema has user ownership but no organization tenant membership or atomic expected-revision concurrency. A legacy `workflow_versions.version_number` history table exists, but it has no unique workflow/version constraint or compare-and-swap update contract. Implementing a nominal adapter now would misrepresent authorization and concurrency guarantees; FND-031 owns that work after FND-022/FND-023 establish the model. Existing app-shell package imports remain migration debt until the application facades are in place.

### FND-013 — Add automated module/package dependency-boundary checks

- **Status:** Complete — source and manifest direction, public exports, client/server separation, cross-package relative imports, and dependency cycles are enforced with negative fixtures in CI. App-shell package restrictions are enforced after facade migration in FND-051.
- **Depends on:** FND-010, FND-011.

- [x] Add a deterministic boundary checker to the repository's validation pipeline.
- [x] Reject sibling-domain imports, private module paths, cross-package relative imports, package-to-module imports and dependencies, workspace-package imports outside core adapters within the module layer, and module dependency cycles.
- [x] Reject server-only module exports from browser/client entry points, including `src/client.ts`.
- [x] Require each module to document its public surface and declare root, `./client`, and `./server` exports.
- [x] **Acceptance:** negative fixtures intentionally violating each module/package rule fail CI.
- [x] **Acceptance:** approved imports pass.
- [x] **Acceptance:** checks run in a clean checkout.

Strict `apps/web` and `apps/api` import enforcement follows the application facade migration and is tracked under FND-051. This removes the previous dependency cycle in which Phase 2 required FND-013 while the final app-shell portion of FND-013 itself required Phase 2.

## Phase 2 — Application facades and frontend extraction

**Entry requirement:** FND-010 through FND-013 are complete. Establish the web facade before extracting domain ownership. Domain extractions may run in parallel only with separate path ownership.

### FND-020 — Establish the web application facade

- **Status:** Complete
- **Depends on:** FND-010, FND-011, FND-012, FND-013.

- [x] Implement `modules/application/web` as the application entry point for non-authentication remote web operations. Auth/session ownership is extracted separately under FND-021.
- [x] Import the currently extracted domain module's public registration contract and wire it through the generic module registry/port/event contracts in `modules/core`; do not let domain modules import or invoke peers.
- [x] Keep application composition free of domain rules.
- [x] Expose typed operations, query descriptors, event subscriptions, and commands for the migrated web use cases.
- [x] **Acceptance:** existing workflow, workspace, execution, secret, template, and editor remote operations are routed through the facade rather than the legacy API client.
- [x] **Acceptance:** the web app no longer declares `@repo/client` as a direct dependency.

### FND-021 — Extract authentication and session ownership

- **Status:** Complete — implementation and CI verification passed in run [47834325634](https://github.com/the-mindful-dude/clarity-make/actions/runs/47834325634).
- **Depends on:** FND-020, FND-011, FND-012, FND-013.

- [x] Move authentication use cases and browser session lifecycle/state into `modules/authentication`; React consumes immutable session snapshots.
- [x] Wrap Supabase browser/server auth provider packages behind core adapters.
- [x] Keep route guards, redirects, cookie storage, and page rendering in the web/API shells.
- [x] **Acceptance:** application shells, data packages, and domain modules do not import `@repo/auth` directly; vendor imports remain in core adapters.
- [x] **Acceptance:** authentication module tests cover session initialization races, event subscriptions, cleanup, and sign-in/sign-out failures.
- [x] Define and test a server-only permission-context resolver using verified identity and trusted organization/workspace membership facts. Never treat user metadata roles as tenant permissions.

The authorization context is a trusted, immutable per-request snapshot. Core stores opaque resource membership facts; organization/workspace modules own role semantics. The resolver is wired to an injected trusted membership reader, but the database-backed reader and tenant schema remain gated by FND-031. Authenticated identity alone grants no organization or workspace access.

### FND-022 — Extract organization and workspace domains

- **Status:** Complete — implementation and CI verification passed in run [47831727146](https://github.com/the-mindful-dude/clarity-make/actions/runs/47831727146).
- **Depends on:** FND-020, FND-011, FND-012, FND-013.

- [x] Create `modules/organization` and `modules/workspace` with isolated domain rules, membership/access contracts, query definitions, and state where needed.
- [x] Implement the initial role vocabulary: Organization Owner/Admin/Member and Workspace Admin/Editor/Viewer.
- [x] Define the role-to-action matrix, owner-only operations, invitation behavior, and how organization administration interacts with workspace membership before enforcing permissions.
- [x] Projects inherit the workspace role. Do not add project-specific roles, ACLs, or membership overrides in the initial model.
- [x] Keep cross-domain coordination in application composition through core contracts.
- [x] **Acceptance:** modules do not import each other
- [x] **Acceptance:** project access resolves through workspace membership
- [x] **Acceptance:** role changes affect all projects in the workspace
- [x] **Acceptance:** tenant-isolation and negative authorization tests pass.

### FND-023 — Extract projects and Assembly authoring state

- **Status:** In progress — domain extraction, complete workspace namespace migration, full build, typecheck, lint, tests, and boundary checks are verified in Vercel Sandbox; GitHub Actions verification for the pushed commit remains outstanding
- **Depends on:** FND-020, FND-011, FND-012, FND-013.

- [x] Create `modules/projects` and `modules/assemblies`.
- [x] Keep project metadata/revision rules in `@repo/projects` and add revisioned Assembly draft operations in `@repo/assemblies`.
- [x] Keep canvas layout separate from executable Assembly source; layout revisions do not change source revisions.
- [x] Each module owns stable query keys, query descriptors, and mutation descriptors shaped for TanStack Query. The app supplies repositories and QueryClient lifecycle; no TanStack runtime dependency is introduced into the domain modules.
- [x] **Acceptance:** no project or Assembly domain logic remains in apps/web providers/hooks or apps/api controllers (36 files audited; stale workflow terminology corrected).
- [x] **Acceptance:** project and Assembly revision conflicts are tested.
- [x] Migrate all internal workspace package identities and references to `@repo/*`; regenerate and verify the pnpm lockfile.
- [x] Verify module READMEs, root/client/server exports, and unique workspace package identities.

Assembly source is opaque, immutable JSON-safe authoring data. Clarity does not interpret or compile it; Neuron remains authoritative for Assembly semantics and builds. Persistence, tenant scoping, and atomic database compare-and-swap remain gated by FND-031.

### FND-024 — Establish capability and catalogue domains

- **Status:** In progress — versioned Capability and catalogue contracts, publication lifecycle, and application/web query contracts are implemented; editor/API integration remains.
- **Depends on:** FND-020, FND-011, FND-012, FND-013.

- [x] Create modules/capabilities and modules/catalog with README files and root, client, and server exports.
- [x] Define versioned visual Capability contracts, trust metadata, input/output JSON Schema documents, and explicit publishing boundaries.
- [x] Keep the visual Capability identity distinct from the Neuron runtime reference and version.
- [x] Keep catalogue records independent from projects and assemblies; do not add reusable Assembly nesting, subassembly nodes, flattening, expansion, or wrapper Capability logic.
- [ ] **Acceptance:** editor/application consumers use Capability catalogue contracts end-to-end; the application/web reader and query contract exist, while editor wiring awaits the API adapter.
- [x] **Acceptance:** no catalogue module imports an Assembly/project implementation.
- [x] **Acceptance:** no subassembly behavior exists.

Catalogue persistence and trusted publisher-authority resolution remain server/API work. Capability trust metadata is evidence, not authorization. Neuron remains authoritative for runtime resolution, schema interpretation, Assembly compilation, and execution.

## Phase 3 — API application boundary

**Entry requirement:** the web application facade and initial domain ownership slices are established. Keep API transport work behind the same core contracts.

### FND-030 — Establish the API application facade

- **Status:** In progress
- **Depends on:** FND-020, FND-021, FND-022, FND-023, FND-024, FND-011, FND-012, FND-013.

- [ ] Implement `modules/application/api` as the application entry point for API operations.
- [ ] Move use cases, authorization decisions, persistence orchestration, and provider coordination out of `apps/api`.
- [ ] Keep `apps/api` responsible for server setup, route registration, middleware, transport validation, and response mapping.
- [ ] **Acceptance:** `apps/api` contains no business use cases, repository logic, or direct workspace-package imports.

### FND-031 — Extract persistence and provider adapters

- **Status:** Not started
- **Depends on:** FND-030, FND-011, FND-012, FND-022, FND-023.

- [ ] Establish the organization/workspace ownership and authoritative atomic expected-revision contract, including constraints, backfill, integrity checks, and rollback, before implementing tenant-scoped persistence. The legacy `workflow_versions.version_number` history alone is not concurrency control. Never map a user ID to a tenant ID or synthesize a revision.
- [ ] Move repository implementations behind core ports and core server adapters.
- [ ] Ensure transaction and ownership checks live at the persistence/application boundary, not duplicated in route controllers.
- [ ] Add adapter tests and tenant-consistency tests.
- [ ] **Acceptance:** replacing the database/auth/API-client package changes core adapters only
- [ ] **Acceptance:** domain and app modules compile without vendor imports.

### FND-032 — Standardize API transport contracts

- **Status:** Not started
- **Depends on:** FND-030, FND-031.

- [ ] Define versioned request/response DTOs, structured errors, pagination, idempotency, and event cursor behavior.
- [ ] Keep transport DTO mapping in the API shell and stable application contracts in core.
- [ ] **Acceptance:** API route tests exercise the application facade with fakes
- [ ] **Acceptance:** no route imports database repositories or Neuron internals.

## Phase 4 — Neuron and event integration foundation

**Entry requirement:** core contracts, package adapters, boundary checks, initial domain ownership, and API application composition are in place. Neuron-specific work starts with the versioned Assembly document contract.

### FND-040 — Define the Assembly document contract

- **Status:** Not started
- **Depends on:** FND-011, FND-012, FND-013, FND-023, FND-024.

- [ ] Define a versioned Clarity Assembly draft contract and a separate editor-layout contract.
- [ ] Map typed invocations, parameters, bindings, conditions, and results to Neuron's canonical Assembly manifest.
- [ ] Record the exact Neuron compatibility/version range for each supported build.
- [ ] **Acceptance:** valid draft fixtures build into reproducible Neuron manifests
- [ ] **Acceptance:** invalid mappings produce structured diagnostics
- [ ] **Acceptance:** editor layout does not affect the build hash.

### FND-041 — Implement the Neuron core adapter

- **Status:** Not started
- **Depends on:** FND-040, FND-011, FND-012, FND-013.

- [ ] Implement a typed core port and replaceable adapter around Neuron's supported CLI/API contracts.
- [ ] Support build, validation, registration, Assembly addressing, execution, event history/streaming, result retrieval, cancellation, and signal operations only where supported by the pinned Neuron contract.
- [ ] Explicitly exclude nested Assembly/subassembly composition and all emulation strategies until native Neuron support is released and reviewed.
- [ ] Do not copy Neuron Go implementation code or reproduce N.O.R.E. execution semantics in Clarity.
- [ ] **Acceptance:** an integration test builds, registers, executes, streams, and retrieves the result of one minimal Assembly against a pinned Neuron revision.

### FND-042 — Define real-time event contracts

- **Status:** Not started
- **Depends on:** FND-011, FND-040, FND-041.

- [ ] Separate agent-session events, project revision/change events, and Neuron execution events.
- [ ] Define event IDs, cursors, sequence ordering, replay, reconnect, idempotency, and client projection behavior.
- [ ] **Acceptance:** a reconnecting client can resume from a cursor without losing or duplicating a committed project revision or execution event.

### FND-043 — Implement Eve behind the AgentService port

- **Status:** Not started
- **Depends on:** FND-011, FND-022, FND-030, FND-042.

- [ ] Define the stable, framework-neutral `AgentService` contract in core.
- [ ] Implement the selected Eve integration in a server-only adapter; no other module or app imports Eve SDK types.
- [ ] Expose typed, permission-checked tools for project context, Capability discovery, revision-aware Assembly edits, Neuron validation/build, GitHub, and deployment operations.
- [ ] Keep agent-session events distinct from project-change and Neuron execution events; require base revisions for writes and approval for configured high-impact operations.
- [ ] **Acceptance:** port contract tests pass with a fake implementation
- [ ] **Acceptance:** Eve adapter integration tests cover tool lifecycle, authorization, stale-revision rejection, and approval gates
- [ ] **Acceptance:** no Eve import escapes the adapter.

### FND-044 — Establish one GitHub repository per project

- **Status:** Not started
- **Depends on:** FND-011, FND-022, FND-030, FND-031.

- [ ] Define the GitHub connection and synchronization contract in core.
- [ ] Enforce a one-to-one Project-to-repository relationship; each project receives one dedicated repository.
- [ ] Support organization-level GitHub App authorization while preserving project-specific repository identity, branch, commit, revision, and sync/conflict state.
- [ ] Do not implement monorepository mode or multiple repository layouts in the foundation.
- [ ] **Acceptance:** integration tests prove that a repository cannot be attached to multiple projects and that independent project sync states do not collide.

### FND-045 — Deliver the first shared managed Neuron service

- **Status:** Not started
- **Depends on:** FND-022, FND-030, FND-031, FND-041, FND-042.

- [ ] Define the deployment target contract around a Clarity-operated managed Neuron service behind an authenticated gateway. Do not provision one VM/VPS per Clarity project.
- [ ] Route project operations through the Clarity API/gateway. Derive tenant and project identity from trusted server-side auth context, authorize each operation, and map projects to isolated Neuron Assembly identities. Never expose a raw unauthenticated Neuron endpoint or service credential to the browser.
- [ ] Permit one shared Neuron runtime process only after integration tests prove tenant isolation across registration, execution, events, results and administration; concurrent execution safety; and persistence across restarts. If the pinned Neuron contract cannot prove this, use isolated runtime instances behind the shared control plane rather than unsafe in-process multi-tenancy.
- [ ] Use Neuron's documented PostgreSQL storage provider for durable runtime state and managed PostgreSQL for Clarity data. Treat local service filesystems as ephemeral; verify backups, restore and restart behavior. Do not claim that in-memory executions resume automatically after restart unless the pinned Neuron contract guarantees it.
- [ ] Provide health/connectivity checks, server-side credentials, a documented reference deployment and an operational smoke test. Render plus Neon is the initial low-cost reference; free compute is prototype-only when cold starts and availability limits are acceptable. Keep provider selection replaceable and do not require Kubernetes, a multi-node control plane or unsupported remote/container Capability Runtime features.
- [ ] **Acceptance:** a clean managed Neuron service can be connected through the gateway, validate/build/register/execute a minimal Assembly, isolate two projects under concurrent execution, preserve durable records through a restart, and pass negative tests proving that one project cannot inspect/control another project's data or executions. Deployment docs state the selected tier's availability and persistence limitations.

## Phase 5 — Foundation quality gates and legacy cutover

**Entry requirement:** the relevant domain extractions, web/API facades, and Neuron integration contracts are complete. Run query/state migration and cutover only against the approved facades and tested adapters.

### FND-050 — Migrate module-owned query and state behavior

- **Status:** Not started
- **Depends on:** FND-020, FND-021, FND-022, FND-023, FND-024, FND-013.

- [ ] Move browser server-state queries to TanStack Query definitions owned by each domain module.
- [ ] Move transient state into each module's own store; avoid cross-domain global stores and duplicated state ownership.
- [ ] Standardize query keys, cancellation, invalidation, stale-time policy, and optimistic updates per module.
- [ ] **Acceptance:** apps/web has no domain data hooks/store implementations
- [ ] **Acceptance:** every query is owned and tested by one module.
- [ ] **Acceptance:** domain data hooks/stores are removed from the web shell; route components contain presentation and interaction only.

### FND-051 — Migrate UI and API shells to the new boundaries

- **Status:** Not started
- **Depends on:** FND-020, FND-021, FND-022, FND-023, FND-024, FND-030, FND-031, FND-032, FND-050.

- [ ] Replace direct application-to-package and app-to-domain imports with the approved facades.
- [ ] Keep `apps/web` as the UI shell and `apps/api` as the HTTP shell.
- [ ] Reject direct `apps/web` imports of domain modules, `modules/core`, or workspace packages; Clarity-owned behavior enters only through `modules/application/web`.
- [ ] Reject direct `apps/api` business-operation imports from domain modules or workspace packages; application operations enter only through `modules/application/api`.
- [x] Enable web-shell browser import restrictions after the web facade migration; allow the server facade only from server entry files.
- [ ] Enable strict API-shell restrictions once `modules/application/api` is exported and the API facade migration is complete.
- [ ] **Acceptance:** automated boundary checks report zero violations
- [ ] **Acceptance:** feature flows continue through the facades.
- [ ] **Acceptance:** web routes/components contain presentation and interaction only; Clarity-owned behavior is delegated to application facades and domain modules.

### FND-052 — Retire legacy execution dependencies

- **Status:** Not started
- **Depends on:** FND-041, FND-045, FND-051.

- [ ] Switch project build/deploy/execute paths to the Neuron adapter.
- [ ] Remove old Runtime/node package dependencies from active app paths only after parity and migration checks pass.
- [ ] Preserve an import/compatibility tool only if a documented migration requires it; do not maintain old execution behavior.
- [ ] **Acceptance:** no active production path imports the old Runtime or node executor
- [ ] **Acceptance:** representative legacy projects have a verified migration/export path.

### FND-053 — Foundation exit review

- **Status:** Not started
- **Depends on:** FND-001 through FND-052 (all applicable tasks).

- [ ] Run clean-install build, typecheck, lint, tests, boundary checks, adapter contract tests, and theme/accessibility checks.
- [ ] Verify server/client package separation, tenant authorization, revision concurrency, and Neuron compatibility.
- [ ] Reconcile docs with the code and remove temporary migration adapters that are no longer needed.
- [ ] **Acceptance:** architecture review approves the boundary graph
- [ ] **Acceptance:** all critical checks pass
- [ ] **Acceptance:** only then is feature backlog creation authorized.

## Foundation exit criteria

These are release gates, not a separate work phase. Keep every item unchecked until FND-053 records the evidence and review outcome.

- [ ] `apps/web` imports Clarity-owned workspace code only from `modules/application/web`; no domain module, core module, or workspace package is imported directly.
- [ ] `apps/api` imports application operations only from `modules/application/api`.
- [ ] Domain modules have no direct sibling-module imports; application composition wires public registrations through core.
- [ ] Only core adapters import workspace packages.
- [ ] Organization and workspace role behavior is server-enforced; projects inherit workspace access without project-specific overrides.
- [ ] Packages do not import modules.
- [ ] Each module owns its state and TanStack Query implementation where relevant.
- [ ] Domain data/business logic has been removed from both app shells.
- [ ] Neuron handles Assembly compilation and execution; no subassembly logic exists before native Neuron support.
- [ ] Eve is isolated behind the `AgentService` port; GitHub has one repository per project; the shared managed Neuron service is protected by tested tenant isolation and durable persistence.
- [ ] Both dark and light themes have been verified for all UI surfaces.
- [ ] Boundary rules are enforced by CI and have negative tests.

This file deliberately does not contain future product feature tickets. Once the foundation passes, create a separate feature backlog from the approved vision and architecture.