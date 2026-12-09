# Target Architecture

## 1. Architecture objective

Clarity is a modular application and control plane around Neuron. The architecture separates domain ownership, application composition, transport shells, and replaceable infrastructure packages.

The repository must distinguish two concepts:

- `modules/` contains product modules and application composition.
- `packages/` contains reusable technical packages and vendor/provider adapters.

A product domain such as organization management belongs in `modules/organization`, not `packages/organization`.

The current repository has not completed this migration. The [current-to-target migration map](../../.agents/context/CURRENT_TO_TARGET_MAP.md) records the baseline ownership/dependency inventory. Do not assume the target directories or boundaries already exist.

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

The actual module list may be adjusted during the inventory task, but each module must have one declared responsibility and an explicit public entry point.

### Approved architecture decisions

- **Frontend boundary:** `apps/web` consumes Clarity-owned business behavior only through `modules/application/web`. Only the explicit host composition roots (`apps/web/lib/application.ts` and server-side auth composition files) may select adapters from `modules/core`; routes, components, and providers do not import core or domain modules.
- **Module composition:** application composition wires public domain-module registrations through the generic registration and port contracts owned by `modules/core`. Domain modules never import peer modules.
- **Provider selection:** application facades accept provider-neutral core ports and do not select concrete providers. Web/API host composition roots construct and inject provider adapters; replacing an authentication or realtime provider should change its adapter and composition binding, not domain or application use cases.
- **Persistence boundary:** domain/application operations consume repository contracts, not ORM or SQL types. Provider-specific schema, migrations, query construction, and transaction mechanics remain inside server-only persistence adapters. FND-031 must establish organization/workspace ownership and the authoritative atomic expected-revision contract before tenant-scoped persistence is implemented or existing data is cut over.
- **Authorization:** organization roles are Owner, Admin, and Member; workspace roles are Admin, Editor, and Viewer. Project access inherits from the containing workspace; there are no project-specific role overrides in the initial model.
- **Nested Assemblies:** defer all subassembly composition until Neuron provides native nested-Assembly support. Clarity implements no flattening, expansion, or emulation in the meantime.
- **Agent:** Eve is the chosen orchestration framework and is accessed only behind the `AgentService` port.
- **GitHub:** each Clarity project has one dedicated GitHub repository.
- **Initial hosting:** Clarity operates a shared managed Neuron service behind an authenticated gateway; do not provision one VM/VPS per project. A single runtime process serves multiple projects only after tenant isolation, concurrency and restart-persistence tests pass. Otherwise, isolate runtime instances behind the same shared control plane. Use durable PostgreSQL-backed storage and keep hosting providers replaceable.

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
- Ports for persistence, authentication, HTTP/API access, Neuron, GitHub, model providers, deployment targets, events, and clock/ID services.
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

### 3.4 Module conventions

#### Naming and package identity

- Use lowercase kebab-case for module directory names: `modules/<domain-name>/`.
- Use the scoped package identity `@repo/<module-name>` for a module that needs package-manager resolution or independent package metadata. The package name must match the directory name.
- Keep domain logic in modules/; do not place product domains in packages/.
- A module has one intentional public root entry point. Consumers import from that root, never from private source paths.
- Do not add workspace packages, module manifests, or empty module directories before the module workspace is established.

#### Public API and versioning

- Declare public exports explicitly with a package exports map. Do not use wildcard exports that expose internal files.
- Keep browser-safe exports at the package root (or a clearly named browser/client subpath) and server-only exports behind an explicit ./server subpath. The browser entry point must not re-export server modules, database clients, credentials, or Node-only adapters.
- Use semantic versioning for a contract/package that is independently released or consumed across independently deployed components. A private, lockstep workspace module does not need artificial independent release churn; its compatibility is governed by the repository change and integration checks.
- Persisted or externally exchanged event schemas use an explicit positive integer schemaVersion. Increment it when the serialized contract changes incompatibly; additive changes still require compatibility review and tests against supported readers. Do not treat a package version as an event schema version.
- Do not infer a payload version from its shape. Validate against an explicit versioned schema at the transport or persistence boundary.

#### Results and errors

- Use a discriminated result type for expected operation outcomes: `{ ok: true, value: T }` or `{ ok: false, error: E }`. Do not use exceptions for ordinary validation, authorization denial, not-found, or conflict outcomes.
- Unexpected infrastructure/programming failures may throw and must be handled at the application/transport boundary; do not silently convert unknown failures into success or generic validation errors.
- Error contracts use stable, namespaced machine-readable codes (for example, projects.not_found or auth.forbidden), a safe human-readable message, and optional structured field/metadata details.
- Do not expose stack traces, provider response bodies, SQL details, credentials, or internal causes in public errors. Preserve internal causes only in server-side logs with appropriate redaction.
- Keep domain validation errors distinct from transport/HTTP status mapping. The API shell maps application errors to protocol responses.

#### Request and authorization context

- Keep request metadata separate from authenticated actor identity. Request metadata may include a request ID, correlation ID, locale, and received timestamp; it is not proof of identity or permission.
- Represent actor identity explicitly and derive it only from verified server-side authentication. Never accept a client-provided actor, organization, workspace, or role as authoritative.
- Authorization context contains the verified actor and the tenant/resource scope established by server-side authentication and membership lookup. Include organization/workspace identifiers and effective roles only after checking membership and resource relationships.
- Pass context explicitly to application operations and ports that need it. Do not use ambient mutable global context, browser state, or untrusted request fields as an authorization source.
- Fail closed when a role-to-action rule is not defined. Keep authorization policy in the owning application/domain boundary, not in a generic transport DTO.

#### Ports and adapters

- Define ports as small, typed interfaces at the boundary of the capability that consumes them. Keep them domain-neutral when shared across modules.
- Domain modules depend on core contracts/ports, never concrete provider or workspace-package implementations.
- Put package/provider-specific implementations in core adapters. Keep browser-safe and server-only implementations and exports separate.
- Prefer capability-specific methods and typed inputs/outputs over generic any payloads or vendor SDK types. Do not leak provider types through public module contracts.
- Use fakes for deterministic unit/contract tests; test real adapters separately against the supported provider contract.

#### Events

- Events are immutable, typed contracts. Each persisted/integration event envelope includes a stable event ID, event type, positive integer schema version, occurrence timestamp, and typed payload.
- Include aggregate/resource identity and correlation/causation identifiers where they are needed to order, trace, or relate operations. Do not add fields without a defined consumer or operational purpose.
- Define delivery semantics explicitly: whether the stream is at-most-once or at-least-once, how consumers deduplicate by event ID, how replay cursors are represented, and how ordering is scoped.
- Consumers must be idempotent when delivery can repeat. A retry must not apply the same state transition twice.
- Keep agent-session, project-change, and Neuron-execution events as distinct event domains; do not combine unrelated lifecycles into an untyped global event bus.

#### Module directory selection

Create only directories justified by actual responsibilities:

| Directory | Create it when | Typical ownership |
|---|---|---|
| domain/ | The module has invariants, value objects, entities, or domain policies | Domain types and invariant rules |
| application/ | The module has use cases coordinating domain behavior and ports | Commands, queries/use cases, orchestration |
| queries/ | The module owns browser-facing server-state operations | TanStack Query keys, options, hooks, mutations and invalidation |
| state/ | The module has transient client state that cannot be derived from server state | Module-owned store and state transitions |
| tests/ | Tests benefit from a separate module-level test tree rather than colocated tests | Unit, contract and integration tests |

A module may colocate small tests next to source instead of creating tests/. Do not create placeholder directories or split files solely to match this table. A typical module may contain domain/, application/, and a public index.ts; add query/state layers only when needed.

#### Sample contract fixture

A module-contract fixture under tests/fixtures/module-contracts/ demonstrates public package exports, a typed result/error contract, explicit request/authorization context separation, a port, and a typed/versioned event. It validates contract conventions; it is not a production domain module.

### 3.5 Frontend shell

`apps/web` owns routes, layout, visual components, accessibility, responsive behavior, and interaction presentation.

The sole Clarity-owned workspace entry point available to the web application is `modules/application/web`. All business behavior, domain data access, query operations, commands, and application events must pass through that facade.

The web application must not import:

- Any domain module (including its public entry point).
- `modules/core` or core adapter implementations.
- Any workspace package, including `packages/api-client`, `packages/auth`, `packages/db`, `packages/shared`, or `packages/ui`.
- API implementation files, server-only adapters, or another app's implementation.

Local files owned by `apps/web` may import other local web-app files. Framework/runtime imports required to run the Next.js presentation shell (such as React and Next.js) remain host-level dependencies; they must not be used to reach Clarity domain behavior or infrastructure. Do not add a design-system package exception: any reusable presentation dependency must be exposed through the approved application boundary or remain local to the web app until an explicit architecture decision changes this rule.

The web app must not own duplicated domain state, API calls, query keys, or business rules. UI composition and presentation remain in the app shell; module-owned behavior is exposed by the application facade.

### 3.6 API shell

`apps/api` is a transport boundary, not the implementation location for product use cases.

It may own HTTP server setup, route registration, middleware, request/response adaptation, transport-level validation, and protocol concerns. It must call `modules/application/api` for application operations.

It must not import workspace packages, database repositories, domain module internals, Neuron implementation internals, or UI modules. Controllers should be thin: authenticate/authorize at the appropriate boundary, validate transport input, invoke an application operation, and map the result to an HTTP response.

Business logic, persistence orchestration, and provider integration belong in modules and core adapters.

### 3.7 Package restrictions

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

## 5. Neuron boundary

Neuron is the only workflow composition compiler and execution runtime.

Clarity responsibilities:
- Authoring a visual Assembly draft.
- Maintaining project identity, revisions, editor layout, and metadata.
- Discovering and searching the Capability catalogue.
- Requesting validation, build, registration, and execution through a Neuron adapter.
- Presenting build results, execution events, logs, and results.
- Managing deployment targets and authorization.

Neuron responsibilities:
- Canonical Assembly contracts and validation.
- Assembly compilation and execution planning.
- Capability Runtime resolution and version freezing.
- Assembly registration, instance lifecycle, scheduling, and execution.
- Execution persistence, event history, event streaming, results, cancellation, and signal delivery within its supported contract.

The Clarity adapter uses Neuron's supported public CLI/API/SDK contracts. It must not import Neuron Go internals or duplicate N.O.R.E. semantics in TypeScript.

Pin or record the Neuron tool/runtime version and the exact Assembly artifact hash used for each build/deployment. Compatibility checks must fail clearly on unsupported contracts.

### Assembly document and editor layout

Keep executable Assembly semantics separate from presentation metadata:

- Assembly source: typed capability declarations, invocations, bindings, conditions, parameters, and result contract.
- Clarity project metadata: project name, description, catalogue selections, ownership, and revision metadata.
- Editor layout: node positions, viewport, groups, visual annotations, and other presentation-only data.

An exported project must build without the Clarity frontend. Editor layout must never change runtime semantics.

The current Neuron contract reviewed for this architecture does not establish native nested-Assembly support. **Subassembly composition is deferred until Neuron explicitly ships and documents native nested-Assembly support.** Until that gate is met, Clarity must not implement nested Assembly authoring or execution, compile-time flattening, expansion/inlining, fake Capability Runtime wrappers, or any other emulation. A later implementation requires a separate compatibility review against the supported Neuron contract; it is not part of the current foundation scope.

## 6. Agent architecture

The agent is an application capability, not the workflow runtime.

Keep the `AgentService` port in core and use Eve as the selected orchestration framework behind a server-side adapter. Clarity must not leak Eve SDK types into domain modules, application-facing contracts, or the web UI.

The agent operates through typed, permission-checked tools for:
- Reading project and Assembly context.
- Searching the Capability catalogue.
- Proposing and applying revision-aware Assembly patches.
- Validating and building through Neuron.
- Managing GitHub synchronization and deployments when authorized.

Keep two event domains distinct:

1. Agent-session events: user-visible progress, messages, tool lifecycle, approval requests, and terminal status.
2. Project-change events: revision, patch, validation, build, and deployment changes.

Every write includes a base project revision. Reject or reconcile stale patches rather than overwriting concurrent human edits. Record actor, session, tool, patch, revision, validation outcome, and approval. Require approval for configured high-impact actions. Credentials and plaintext secrets are never included in model context or Assembly source.

Model selection is provider-neutral. Provider credentials and routing policy are stored server-side and governed by organization settings. Model capabilities (tool calls, structured output, image input, streaming) must be checked before selection.

Neuron executes user Assemblies. Eve coordinates agent work. Neither should take ownership of the other's lifecycle.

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
- **Organization Admin:** administers organization settings and non-owner membership, may create workspaces, but does not automatically administer existing workspaces.
- **Organization Member:** a member of the organization; membership alone does not grant access to every workspace or project.
- **Workspace Admin:** administers workspace membership, settings, and projects.
- **Workspace Editor:** can make authorized changes to projects and Assemblies in the workspace.
- **Workspace Viewer:** has read-only access to projects in the workspace.

The initial role-to-action matrix is:

| Organization action | Owner | Admin | Member |
| --- | --- | --- | --- |
| Read organization | Yes | Yes | Yes |
| Update organization settings | Yes | Yes | No |
| Create a workspace | Yes | Yes | No |
| Invite/manage non-owner organization members | Yes | Yes | No |
| Delete the organization | Yes | No | No |
| Transfer organization ownership | Yes | No | No |
| Manage the current organization owner | No | No | No |

| Workspace/project action | Workspace Admin | Workspace Editor | Workspace Viewer |
| --- | --- | --- | --- |
| Read workspace and projects | Yes | Yes | Yes |
| Update/delete workspace and manage workspace members | Yes | No | No |
| Invite workspace members | Yes | No | No |
| Read projects | Yes | Yes | Yes |
| Edit projects and Assemblies | Yes | Yes | No |
| Create/delete projects | Yes | No | No |

Project access is inherited from the containing workspace. Every project action
requires an active organization membership and an active membership in the
project's workspace; organization Owner, Admin, or Member roles do not bypass
workspace membership. The workspace role determines the permitted project
action. A change to a user's workspace role therefore changes that user's
access to every project in that workspace. The initial model has no
project-specific role, ACL, or membership override. Fail closed for any action
not listed in the matrix. High-impact operations such as secret access,
provider management, publishing, GitHub administration, and production
deployment require separate explicit permissions; the matrix does not imply
those permissions.

Organization invitations may assign Admin or Member, never Owner. Workspace
invitations may assign Admin, Editor, or Viewer and may be accepted only by a
user with an active membership in the owning organization. Both invitation
types are pending until accepted, expire at their recorded expiry time, require
the accepting user's verified email to match the invitation, and may be revoked
by an authorized administrator. Ownership transfer is a separate owner-only
operation: the selected active organization member becomes Owner and the
former Owner becomes Admin. Organization Admin cannot manage the Owner.
Workspace membership changes are limited to Workspace Admins, and the last
active Workspace Admin cannot be removed or demoted.

Derive organization and actor identity from authenticated, authorized context.
Never trust client-supplied owner IDs, roles, membership status, or tenant
identifiers. The organization-membership and workspace-membership facts passed
to domain policies must be resolved server-side. Enforce tenant consistency
through repository predicates, transactions, foreign keys, and where
appropriate composite constraints. Organization/workspace connections and
secrets are scoped and audited. Never share a credential merely because two
projects reference the same provider name.
## 8. GitHub and deployment boundaries

GitHub is a source-control adapter, not the source of truth for runtime execution.

The initial repository relationship is one-to-one: every Clarity project has exactly one dedicated GitHub repository, and a repository is not shared by multiple Clarity projects. The organization may use a shared GitHub App installation/connection to authorize repository operations, but each project keeps its own repository identity and synchronization state. Do not implement organization monorepository mode or configurable multi-project repository layouts in the foundation.

A project synchronization record includes repository identity, installation/owner context, default branch, commit SHA, project revision, Assembly path, sync state, and conflict information. Repository synchronization is independent of deployment. A project may be committed without being deployed, and a validated Assembly may be deployed without making its source public.

Deployment providers implement a core port. The first supported Neuron target is a **Clarity-operated managed Neuron service** shared by Clarity projects through an authenticated gateway. Do not provision one VM/VPS per project. Keep the early topology to one shared control plane/gateway and a small managed runtime service. The gateway authenticates callers, derives tenant/project identity from trusted Clarity auth context, authorizes access, and maps each project to its Neuron Assembly identity. The browser never receives an unauthenticated direct runtime endpoint or a service credential.

A single Neuron runtime process may serve multiple projects only after the pinned Neuron contract passes integration tests for tenant isolation across Assembly registration/lookup, executions, events, results and administrative controls; concurrent execution; and restart persistence. Do not infer tenant isolation from CLI remote-endpoint support. If a single process cannot pass those tests, preserve the shared Clarity control plane but isolate runtime instances. Do not ship an unsafe shared process or make per-project VMs the default product model.

Use Neuron's documented PostgreSQL storage provider for durable runtime state and managed PostgreSQL for Clarity data. Do not rely on ephemeral service filesystems or SQLite on ephemeral disk for durable production state. Local disk may hold disposable caches and temporary artifacts only. Verify backup/restore and restart behavior; do not promise in-memory execution resumption after a restart unless the pinned Neuron contract explicitly guarantees it.

A low-cost reference deployment can run the API/gateway and Neuron service on Render with PostgreSQL on Neon. Render Free can support a prototype, but its web services sleep when idle and use ephemeral filesystems with resource limits; it is not a production availability guarantee. Move to an always-on paid compute tier when predictable alpha availability is needed, and benchmark CPU/memory before selecting an instance size. Re-check provider limits at deployment time because free-tier terms can change. Keep compute and database providers behind deployment configuration so they can be replaced without changing domain modules.

A target and release refer to an immutable Neuron build artifact, pinned dependencies, a target environment, and secret references. Do not assume that planned Neuron container/remote Capability Runtime types are already supported. Do not add additional hosting targets or orchestration layers until the shared managed service path is operational and verified. Keep the initial service simple; Kubernetes and a multi-node control plane are not prerequisites.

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
- Adapter contract tests for database, authentication, API client, Neuron, GitHub, model, and deployment boundaries.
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
7. Establish the Clarity Assembly document contract and the Neuron adapter. Prove build, register, execute, stream, result retrieval, and cancellation against a supported Neuron revision.
8. Migrate the editor and project revisions to Assembly source while preserving editor layout separately.
9. Add organization tenancy and migrate existing user-owned data with explicit dry-run, integrity checks, safe backfill, and rollback plan.
10. Integrate the Eve-backed `AgentService`, Capability catalogue, one-repository-per-project GitHub synchronization, and the shared managed Neuron service behind its authenticated gateway after the relevant contracts and permission boundaries are enforced. Keep nested Assembly/subassembly work deferred until Neuron's native contract is available.
11. Retire legacy execution imports and data paths only after no active project or deployment depends on them and the replacement has passed migration verification.

Do not combine this sequence into one repository-wide refactor. Each vertical slice must have a bounded owner, tests, and a revertible change set.
