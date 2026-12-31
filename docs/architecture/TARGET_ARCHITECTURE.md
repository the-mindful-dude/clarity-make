# Target Architecture

## 1. Architecture objective

Clarity is a modular, runtime-agnostic application and control plane. Xiron ([upstream repository](https://github.com/xiron-runtime/xiron), [integration reference](XIRON_RUNTIME_INTEGRATION.md)) is an initial runtime provider, not an architectural dependency. The architecture separates domain ownership, application composition, transport shells, and replaceable infrastructure packages.

The repository must distinguish two concepts:

- `modules/` contains product modules and application composition.
- `packages/` contains reusable technical packages and vendor/provider adapters.

A product domain such as organization management belongs in `modules/organization`, not `packages/organization`.

The current repository has not completed this migration. The [current-to-target migration map](CURRENT_TO_TARGET_MAP.md) records the baseline ownership/dependency inventory; the foundation backlog in [`todos/TODO.md`](../../todos/TODO.md) is the implementation plan for reaching this target. Do not assume the target directories or boundaries already exist.

## 2. Repository shape

The intended structure is:

~~~text
apps/
  web/                         # Next.js UI and route shell
  api/                         # HTTP transport shell

modules/
  core/                        # Shared contracts, ports, events, infrastructure adapters
  application/                 # Composition roots and app-facing facades
  authentication/
  organization/
  workspace/
  projects/
  assemblies/
  capabilities/
  catalog/
  agent/
  integrations/
  github/
  deployments/
  observability/

packages/
  api-client/                  # Typed transport client, created during foundation work
  auth/                        # Existing or replacement auth technology package
  db/                          # Database technology package
  shared/                      # Low-level shared primitives only
  ui/                          # Design-system package, if/when extracted
  tooling/                     # Build, lint, test and code-generation tools

docs/
  VISION.md
  architecture/
    TARGET_ARCHITECTURE.md

todos/
  TODO.md
~~~

The actual module list may be adjusted during the inventory task, but each module must have one declared responsibility and an explicit public entry point. Module package naming, exports, contracts, and registration conventions are specified in [Module Conventions](MODULE_CONVENTIONS.md).

### Approved architecture decisions

- **Frontend boundary:** `apps/web` consumes Clarity-owned business behavior only through `modules/application/web`. It does not import domain modules, `modules/core`, or workspace packages directly.
- **Module composition:** application composition wires public domain-module registrations through the generic registration and port contracts owned by `modules/core`. Domain modules never import peer modules.
- **Authorization:** organization roles are Owner, Admin, and Member; workspace roles are Admin, Editor, and Viewer. Project access inherits from the containing workspace; there are no project-specific role overrides in the initial model.
- **Nested Assemblies:** defer all subassembly composition until Xiron provides native nested-Assembly support. Clarity implements no flattening, expansion, or emulation in the meantime.
- **Agent:** Eve is the chosen orchestration framework and is accessed only behind the `AgentService` port.
- **GitHub:** each Clarity project has one dedicated GitHub repository.
- **Initial hosting:** Clarity operates a shared managed Xiron service behind an authenticated gateway; do not provision one VM/VPS per project. A single runtime process serves multiple projects only after tenant isolation, concurrency and restart-persistence tests pass. Otherwise, isolate runtime instances behind the same shared control plane. Select a storage provider documented by the pinned Xiron revision; PostgreSQL parity is not assumed until integration, backup/restore and restart-persistence tests pass. Keep hosting providers replaceable.

## 3. Dependency rules

### 3.1 Domain-module isolation

A domain module:

- Owns its domain types, use cases, validation, state, query keys, query options, and tests.
- May depend on contracts and ports exported by `modules/core`.
- Must not import another domain module, its internal files, or its state/query implementation.
- Must not import a workspace package directly.
- Must not reach into an application, API route, frontend component, or another module's database implementation.
- Exposes a small, documented public API. Its internal file structure is private.

Cross-domain collaboration is expressed through interfaces, events, and identifiers defined in `modules/core`. The owning module implements its side of a port; application composition wires implementations through the core registration and port contracts. A module must not call a peer module by importing its concrete service.

### 3.2 Core ownership

`modules/core` is the only module allowed to import workspace packages directly. It is the anti-corruption and infrastructure boundary around replaceable technology.

Core owns:

- Stable cross-module contracts, identifiers, DTOs, and result/error shapes.
- Ports for persistence, authentication, HTTP/API access, workflow runtime providers, GitHub, model providers, deployment targets, events, and clock/ID services.
- Typed event definitions and the event publication/subscription contract.
- Dependency-injection or module-registration primitives used by application composition.
- Browser-safe adapters and server-only adapters in separate entry points.

Core must not become a god module. It must not own organization, project, Assembly, or other domain policy. It may wrap a package, but it must not re-export an entire vendor SDK as the product API.

All package-backed adapters must be replaceable without forcing domain modules to change. For example, domain modules use a core project repository port; the core adapter may implement that port through `packages/db` today and a different persistence package later.

Keep browser and server exports separate. A server database adapter must never be reachable from a browser bundle.

### 3.3 Application composition

`modules/application` is the only product-module composition root and the only business-logic surface imported by the application shells.

Provide separate public entry points:

- `modules/application/web` for the browser-facing application facade.
- `modules/application/api` for the server/API-facing application facade.

Each domain module exposes a deliberate public registration contract (for example, a module descriptor or registration function). Application composition imports those public registrations and wires them through the generic registry, port-binding, and event-registration APIs defined in `modules/core`.

Core owns the generic registration contract and infrastructure mechanics; it does not decide domain policy or orchestrate domain-specific use cases. Application composition owns the wiring graph and invokes application operations through the registered module contracts and core ports. This is composition, not a permission for domain modules to depend on one another.

Domain modules must not import, register, or invoke peer modules directly. They provide and consume ports/events declared through core contracts. The application composition root connects the implementations.

### 3.4 Frontend shell

`apps/web` owns routes, layout, visual components, accessibility, responsive behavior, and interaction presentation.

The sole Clarity-owned workspace entry point available to the web application is `modules/application/web`. All business behavior, domain data access, query operations, commands, and application events must pass through that facade.

The web application must not import:

- Any domain module (including its public entry point).
- `modules/core` or core adapter implementations.
- Any workspace package, including `packages/api-client`, `packages/auth`, `packages/db`, `packages/shared`, or `packages/ui`.
- API implementation files, server-only adapters, or another app's implementation.

Local files owned by `apps/web` may import other local web-app files. Framework/runtime imports required to run the Next.js presentation shell (such as React and Next.js) remain host-level dependencies; they must not be used to reach Clarity domain behavior or infrastructure. Do not add a design-system package exception: any reusable presentation dependency must be exposed through the approved application boundary or remain local to the web app until an explicit architecture decision changes this rule.

The web app must not own duplicated domain state, API calls, query keys, or business rules. UI composition and presentation remain in the app shell; module-owned behavior is exposed by the application facade.

### 3.5 API shell

`apps/api` is a transport boundary, not the implementation location for product use cases.

It may own HTTP server setup, route registration, middleware, request/response adaptation, transport-level validation, and protocol concerns. It must call `modules/application/api` for application operations.

It must not import workspace packages, database repositories, domain module internals, Xiron implementation internals, or UI modules. Controllers should be thin: authenticate/authorize at the appropriate boundary, validate transport input, invoke an application operation, and map the result to an HTTP response.

Business logic, persistence orchestration, and provider integration belong in modules and core adapters.

### 3.6 Package restrictions

- Packages must not import modules.
- Domain modules must not import packages.
- Only core adapters may import workspace packages.
- Apps must not import workspace packages for business behavior.
- Cross-package imports must use declared package exports; relative imports across package roots are prohibited.
- No circular module dependency is allowed.

## 4. Module ownership and internal structure

A domain module should use only the directories it needs. A typical structure is:

~~~text
modules/projects/
  src/
    domain/          # Project invariants and domain types
    application/     # Project use cases and port requirements
    queries/         # TanStack Query keys, options, hooks and invalidation
    state/           # Module-owned Zustand or other local state
    contracts/       # Public module contract, implemented through core types
    index.ts         # Deliberate public exports only
  tests/
~~~

Not every module needs both a client query layer and local state. Do not create empty boilerplate. When a module has browser-facing server state, it owns its TanStack Query keys, query options, mutation hooks, and invalidation rules. When it has transient client state, it owns that state store. Avoid one global cross-domain store.

Each module must document:
- What it owns.
- Its public contract.
- The core ports it consumes and provides.
- Its events.
- Its persistence and authorization assumptions.
- How it is tested.

## 5. Workflow runtime boundary

Clarity is a runtime-agnostic control plane. It owns project identity, authorization, Assembly authoring, deployment policy, and the mapping between Clarity resources and runtime resources. It does not own execution scheduling, durability, retries, or recovery.

### Provider-neutral contract

All application and domain code interacts with the `WorkflowRuntimePort` in `modules/core/src/ports/workflow-runtime.ts`. The contract uses Clarity-owned concepts: immutable artifact references, runtime instances, normalized execution states, execution requests/results, cancellation, and signals. It must not expose vendor DTOs, SDK classes, HTTP paths, provider-specific status enums, or provider-specific identifiers as domain types.

The server-side provider resolver selects an explicitly configured provider by stable provider ID. Missing or duplicate providers fail during composition; the system must never silently fail over an in-flight execution to a different provider. Provider choice is an infrastructure configuration, not a project-domain dependency.

The server-only workflow runtime application service (`modules/core/src/runtime/workflow-runtime-application.ts`) coordinates artifact registration, instance provisioning, and execution start through the selected port. It validates provider ownership and resource consistency, requires a stable idempotency key for launch, and propagates cancellation. It is an orchestration boundary, not a second execution engine: durable scheduling, retries, and recovery remain provider responsibilities. Production API routing is not considered migrated until Assembly persistence, authorization, deployment mapping, and application composition are wired to this service.

Provider adapters live behind the core boundary. Xiron is the first implemented adapter, not the canonical runtime abstraction. Its upstream source, reviewed revision, verified capabilities, and production acceptance gates are maintained in the [Xiron runtime integration reference](XIRON_RUNTIME_INTEGRATION.md). Another runtime must be addable by implementing the same port and its capability contract, without changing project, Assembly, deployment, or API domain logic. Provider-specific mapping and compatibility code stays inside that adapter.

### Clarity responsibilities
- Authoring visual Assembly drafts and maintaining project identity, revisions, editor layout, and metadata.
- Discovering and searching the Capability catalogue.
- Validating and producing immutable runtime-neutral artifact references.
- Selecting an allowed runtime provider through server-side deployment configuration.
- Enforcing tenant authorization and mapping Clarity projects to provider-scoped artifact/instance identities.
- Presenting normalized execution state, events, logs, and results.

### Runtime provider responsibilities
- Canonical executable artifact validation/compilation where supported.
- Runtime instance lifecycle and execution scheduling.
- Execution persistence, durability, retry/recovery semantics, and cancellation.
- Event history/streaming, result retrieval, and signal delivery where supported.

Clarity must not reproduce a provider's durable execution engine. The legacy Clarity runtime remains a temporary migration source only; it is not the fallback when a selected external provider is unavailable. Runtime-provider capabilities are explicit, and use cases must reject unsupported operations rather than infer support from provider identity.

### Xiron adapter constraints
The Xiron adapter uses only the public API/CLI/SDK contracts documented in [xiron-runtime/xiron](https://github.com/xiron-runtime/xiron). It must not import Xiron Go internals or reproduce N.O.R.E. semantics in TypeScript. Xiron is still under active development: pin the tested revision, isolate all wire DTOs and compatibility behavior in its adapter, and expect contract changes to be handled there. Do not make Xiron-specific assumptions part of the generic port.

For every provider, record the provider ID, compatibility/version, immutable artifact digest, and provider-scoped artifact/instance references. A provider migration requires an explicit artifact compatibility/export/import strategy; never assume one provider can execute another provider's artifact or that a live execution can be moved between providers.


### Assembly document and editor layout

Keep executable Assembly semantics separate from presentation metadata:

- Assembly source: typed capability declarations, invocations, bindings, conditions, parameters, and result contract.
- Clarity project metadata: project name, description, catalogue selections, ownership, and revision metadata.
- Editor layout: node positions, viewport, groups, visual annotations, and other presentation-only data.

An exported project must build without the Clarity frontend. Editor layout must never change runtime semantics.

The current Xiron contract reviewed for this architecture does not establish native nested-Assembly support. **Subassembly composition is deferred until Xiron explicitly ships and documents native nested-Assembly support.** Until that gate is met, Clarity must not implement nested Assembly authoring or execution, compile-time flattening, expansion/inlining, fake Capability Runtime wrappers, or any other emulation. A later implementation requires a separate compatibility review against the supported Xiron contract; it is not part of the current foundation scope.

## 6. Agent architecture

The agent is an application capability, not the workflow runtime.

Keep the `AgentService` port in core and use Eve as the selected orchestration framework behind a server-side adapter. Clarity must not leak Eve SDK types into domain modules, application-facing contracts, or the web UI.

The agent operates through typed, permission-checked tools for:
- Reading project and Assembly context.
- Searching the Capability catalogue.
- Proposing and applying revision-aware Assembly patches.
- Validating and building through the selected runtime provider's adapter.
- Managing GitHub synchronization and deployments when authorized.

Keep two event domains distinct:

1. Agent-session events: user-visible progress, messages, tool lifecycle, approval requests, and terminal status.
2. Project-change events: revision, patch, validation, build, and deployment changes.

Every write includes a base project revision. Reject or reconcile stale patches rather than overwriting concurrent human edits. Record actor, session, tool, patch, revision, validation outcome, and approval. Require approval for configured high-impact actions. Credentials and plaintext secrets are never included in model context or Assembly source.

Model selection is provider-neutral. Provider credentials and routing policy are stored server-side and governed by organization settings. Model capabilities (tool calls, structured output, image input, streaming) must be checked before selection.

The selected runtime provider executes immutable artifacts. Eve coordinates agent work. Neither should take ownership of the other's lifecycle.

## 7. Organization and authorization model

Organization is the primary ownership and administration boundary. Workspaces provide the project-access boundary.

Target relationships:

~~~text
User
  └── Organization membership: Owner | Admin | Member
        ├── Organization settings, connections and policies
        └── Workspaces
              ├── Workspace membership: Admin | Editor | Viewer
              └── Projects
                    ├── Project revisions and layouts
                    ├── Agent sessions
                    ├── GitHub repository (one per project)
                    └── Deployments
~~~

The role vocabulary is fixed for the initial model:

- **Organization Owner:** owns the organization and its top-level administrative lifecycle.
- **Organization Admin:** administers organization settings, membership, and workspace administration, subject to owner-only operations.
- **Organization Member:** a member of the organization; membership alone does not grant access to every workspace or project.
- **Workspace Admin:** administers workspace membership, settings, and projects.
- **Workspace Editor:** can make authorized changes to projects and Assemblies in the workspace.
- **Workspace Viewer:** has read-only access to projects in the workspace.

Project access is inherited from the containing workspace. The initial model has no project-specific role, ACL, or membership override. A change to a user's workspace role therefore changes that user's access to every project in that workspace.

Authorization is explicit and server-enforced. The initial role-to-action matrix, owner-only operations, invitation lifecycle, and separation between Organization administration and Project-content access are defined in [ORGANIZATION_WORKSPACE_ACCESS.md](ORGANIZATION_WORKSPACE_ACCESS.md). Organization membership alone never grants Project content access; a user must hold a Workspace role. Organization Owner/Admin may administer Workspace settings and membership without implicitly receiving Project content permissions.

Derive organization and actor identity from authenticated, authorized context. Never trust client-supplied owner IDs. Enforce tenant consistency through repository predicates, transactions, foreign keys, and where appropriate composite constraints. Organization/workspace connections and secrets are scoped and audited. Never share a credential merely because two projects reference the same provider name.

## 8. GitHub and deployment boundaries

GitHub is a source-control adapter, not the source of truth for runtime execution.

The initial repository relationship is one-to-one: every Clarity project has exactly one dedicated GitHub repository, and a repository is not shared by multiple Clarity projects. The organization may use a shared GitHub App installation/connection to authorize repository operations, but each project keeps its own repository identity and synchronization state. Do not implement organization monorepository mode or configurable multi-project repository layouts in the foundation.

A project synchronization record includes repository identity, installation/owner context, default branch, commit SHA, project revision, Assembly path, sync state, and conflict information. Repository synchronization is independent of deployment. A project may be committed without being deployed, and a validated Assembly may be deployed without making its source public.

Deployment providers implement core ports. The first runtime deployment target may be a **Clarity-operated managed Xiron service**, exposed through the same authenticated gateway and provider-neutral runtime port used for any later engine. Do not provision one VM/VPS per project. Keep the early topology to one shared control plane/gateway and a small managed runtime service. The gateway authenticates callers, derives tenant/project identity from trusted Clarity auth context, authorizes access, and maps each project to a provider-scoped artifact identity. The browser never receives an unauthenticated direct runtime endpoint or a service credential.

A single Xiron runtime process may serve multiple projects only after the pinned Xiron contract passes integration tests for tenant isolation across Assembly registration/lookup, executions, events, results and administrative controls; concurrent execution; and restart persistence. Do not infer tenant isolation from CLI remote-endpoint support. If a single process cannot pass those tests, preserve the shared Clarity control plane but isolate runtime instances. Do not ship an unsafe shared process or make per-project VMs the default product model.

Use a storage provider documented by the pinned Xiron revision for runtime state. The upstream architecture documents PostgreSQL storage but explicitly states that PostgreSQL parity is unverified without a test DSN; production use is gated on integration, backup/restore and restart tests for the pinned revision. Use managed PostgreSQL for Clarity data. Do not rely on ephemeral service filesystems or SQLite on ephemeral disk for durable production state. Local disk may hold disposable caches and temporary artifacts only. Do not promise in-memory execution resumption after a restart unless the pinned Xiron contract explicitly guarantees it.

A low-cost reference deployment can run the API/gateway and Xiron service on Render with PostgreSQL on Neon. Render Free can support a prototype, but its web services sleep when idle and use ephemeral filesystems with resource limits; it is not a production availability guarantee. Move to an always-on paid compute tier when predictable alpha availability is needed, and benchmark CPU/memory before selecting an instance size. Re-check provider limits at deployment time because free-tier terms can change. Keep compute and database providers behind deployment configuration so they can be replaced without changing domain modules.

A target and release refer to an immutable Xiron build artifact, pinned dependencies, a target environment, and secret references. Do not assume that planned Xiron container/remote Capability Runtime types are already supported. Do not add additional hosting targets or orchestration layers until the shared managed service path is operational and verified. Keep the initial service simple; Kubernetes and a multi-node control plane are not prerequisites.

## 9. UI, styling and themes

The current web application already defines semantic OKLCH tokens for both light (`:root`) and dark (`.dark`) themes in its global stylesheet. Preserve and extend this token contract instead of adding a separate module-specific palette.

Every UI element must work in both themes:
- Page, panel, menu, popover, dialog, sheet, card, input, select, table, tooltip, editor node, and empty/loading/error surfaces use semantic theme tokens.
- Use tokens such as `bg-background`, `bg-card`, `bg-popover`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary`, `text-primary-foreground`, `bg-accent`, `text-accent-foreground`, `ring-ring`, and the semantic status tokens.
- Do not hardcode raw hex/RGB values or use palette-specific Tailwind colors for product UI.
- Blue or other saturated colors must not be used as menu, button, dropdown, input, focus, or ordinary hover-state colors. Interactive hover and pressed states use semantic `accent` / `primary` tokens. Accent gradients may be used decoratively when they do not change interaction semantics.
- Focus rings use the theme's `ring` token and remain visible in both themes.
- Status colors (success, warning, destructive, signal) communicate meaning and are not general decoration.
- Do not hardcode light-theme-only or dark-theme-only surfaces in reusable components.
- Respect reduced-motion preferences, keyboard navigation, focus order, and contrast.
- New and changed UI components require visual checks in both light and dark modes.

Keep component behavior and styling consistent with the existing design system. Extend semantic tokens centrally when a genuinely new visual role is needed; do not introduce one-off colors or duplicate token systems.

## 10. Testing and enforcement

Required checks for the foundation migration:

- Unit tests for domain invariants and use cases.
- Adapter contract tests for database, authentication, API client, Xiron, GitHub, model, and deployment boundaries.
- Module tests for query keys/options, cache invalidation, and module-owned state.
- Application composition tests with fakes for each core port.
- API transport tests that exercise only the application facade.
- Frontend tests that use the web application facade and do not import domain modules.
- Integration tests for cross-module interactions through core ports/events.
- Tenant-isolation and authorization tests for every organization-scoped operation.
- Build tests proving client modules cannot import server adapters.
- UI visual/accessibility regression checks in both themes.

Add automated boundary checks to CI. Fail on:
- Domain-module imports from sibling domain modules.
- Workspace-package imports outside core adapters.
- Business logic imported into apps/web or apps/api.
- Server-only adapter imports in browser entry points.
- Circular dependencies and cross-package relative imports.

A boundary is not established by documentation alone; it must be enforced by tooling and verified in a clean checkout.

## 11. Migration sequence

1. Inventory current routes, providers, stores, repositories, API clients, shared contracts, and package dependencies. Record mappings from current owners to target modules.
2. Establish module workspace/build/test conventions, core contracts, application composition roots, and dependency-boundary checks.
3. Create replaceable adapters in core around current workspace packages. Add a dedicated typed API client package if the current client package does not meet the contract.
4. Extract authentication, organization/workspace, and project domain logic one vertical slice at a time. Keep temporary compatibility facades only at application boundaries.
5. Move browser queries and local state into their owning domain modules. Give each module its own TanStack Query definitions and state; remove duplicated provider/context ownership.
6. Move API use cases and persistence orchestration out of apps/api. Leave thin route and middleware adapters.
7. Establish the Clarity executable-artifact contract and provider-neutral runtime port. Prove build, registration, execution, event delivery, result retrieval, and cancellation with the initial provider adapter.
8. Migrate the editor and project revisions to Assembly source while preserving editor layout separately.
9. Add organization tenancy and migrate existing user-owned data with explicit dry-run, integrity checks, safe backfill, and rollback plan.
10. Integrate the Eve-backed `AgentService`, Capability catalogue, one-repository-per-project GitHub synchronization, and the selected managed runtime provider behind its authenticated gateway after the relevant contracts and permission boundaries are enforced. Keep nested Assembly/subassembly work deferred until Xiron's native contract is available.
11. Retire legacy execution imports and data paths only after no active project or deployment depends on them and the replacement has passed migration verification.

Do not combine this sequence into one repository-wide refactor. Each vertical slice must have a bounded owner, tests, and a revertible change set.
