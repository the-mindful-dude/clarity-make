# Foundation Backlog

This backlog contains only the engineering foundation required before Clarity feature development proceeds on the target architecture. It intentionally does not carry forward the legacy Runtime remediation tasks or the previous audit task IDs.

Operational health scraping and alert rules are documented in [Operational Health Monitoring](../docs/architecture/OPERATIONAL_HEALTH_MONITORING.md). The target contracts and boundaries are defined in [Target Architecture](../docs/architecture/TARGET_ARCHITECTURE.md). Xiron's upstream source, reviewed revision, adapter coverage, and production acceptance gates are recorded in the [Xiron runtime integration reference](../docs/architecture/XIRON_RUNTIME_INTEGRATION.md) ([upstream repository](https://github.com/xiron-runtime/xiron)). The baseline ownership/dependency inventory is recorded in [Current-to-target map](../docs/architecture/CURRENT_TO_TARGET_MAP.md). Product direction is in [Vision](../docs/VISION.md).

## Rules for this backlog

- Work in small, reviewable vertical slices. Do not perform a repository-wide move in one change.
- No new product feature work begins until the foundation exit criteria are met.
- Each task must include tests, migration safety where applicable, and boundary checks.
- Do not extend the legacy Clarity Runtime or node execution model for new product execution. Keep it only as a migration source while a replaceable external runtime integration is implemented; do not build a parallel durable scheduler, lease manager, or recovery engine in Clarity.
- Do not implement nested Assembly/subassembly behavior, compile-time expansion, flattening, or emulation before Xiron provides native nested-Assembly support.
- Do not mark a boundary complete based on folder layout alone. Enforce it in lint/build/CI and prove it with negative tests.
- Keep old and new paths compatible only for the shortest verified migration window. Remove compatibility code after all consumers move.

## Phase 0 — Inventory and contracts

### FND-001 — Current-to-target dependency inventory

- Status: **Complete (initial baseline inventory)**. The checked-in [current-to-target map](../docs/architecture/CURRENT_TO_TARGET_MAP.md) records route, provider, hook, state, query/data-access, use-case, controller, repository, schema and provider-integration ownership, plus explicit gaps and unresolved migration constraints.

- Inventory `apps/web`, `apps/api`, and current workspace packages.
- Map routes, providers, stores, hooks, query/data access, use cases, controllers, repositories, schemas, and provider integrations to their intended owning module.
- Identify all direct workspace-package imports and all cross-domain dependencies.
- Produce one checked-in migration map under `docs/architecture/` with file/path references only where they are needed for implementation.
- Acceptance: every current business capability has one proposed owner; every package dependency has a planned core adapter; no unresolved ownership conflict is hidden in the move plan.

### FND-002 — Shared contracts and module conventions
- Status: **In progress**. Module conventions and initial shared contracts are implemented. GitHub CI has passed dependency installation, build, typecheck, lint, tests, and boundary checks; broader access and event contract coverage remains open.


- Define module naming, public entry-point, versioning, error/result, request-context, authorization-context, port, and event conventions.
- Define when a module needs `domain`, `application`, `queries`, `state`, and `tests`; do not create empty boilerplate directories.
- Define browser-safe and server-only export boundaries.
- Acceptance: a sample domain module passes typecheck/tests and demonstrates allowed imports; contracts are consumed through public exports only.

## Phase 1 — Establish the module skeleton and enforceable boundaries

### FND-010 — Create the modules workspace
- Status: **In progress**. The workspace glob and initial core, application, authentication, and projects packages are added. GitHub CI has passed dependency installation, build, typecheck, lint, tests, and module-boundary checks; broader foundation criteria remain open.


- Establish `modules/core`, `modules/application`, and the first domain module roots under `modules/`.
- Add package/workspace manifests, TypeScript project references, export maps, build ordering, and test discovery.
- Keep product domain modules under `modules/`, never under `packages/`.
- Acceptance: a clean install can build and typecheck the skeleton; every module has an explicit public entry point; no circular dependency exists.

### FND-011 — Define core contracts and registration
- Status: **In progress**. Domain-neutral result/context/event/port contracts and module registration primitives are implemented with integration tests. GitHub CI has passed for the current foundation slice; broader authorization and event-contract coverage remains open.


- Implement stable domain-neutral contracts for IDs, results/errors, request and actor context, access decisions, ports, events, and module registration.
- Keep domain rules out of core.
- Define the public module-registration descriptor/function contract and how application composition registers modules through the generic registry owned by `modules/core`.
- Define how modules provide and consume ports without importing peer modules.
- Acceptance: two example modules are registered by application composition through core and exchange a request/event through core contracts without a direct sibling import.

### FND-012 — Build replaceable package adapters in core

- Status: **In progress**. Added a generic `@repo/api-client` and core `ApiTransportPort` adapter, a server-only Supabase access-token adapter using `@neuron/auth/server`, and a low-level PostgreSQL query/transaction adapter behind a provider-neutral persistence port. Added a Supabase broadcast adapter for typed versioned events, with publish/subscribe lifecycle and contract tests. Added a provider-neutral outbox port and server dispatcher with lease-token guarded acknowledgement, retry scheduling, terminal failure handling, bounded concurrent batch processing (default 10, configurable 1–100), a 500-record claim ceiling, and at-least-once semantics. Dispatcher tests verify the concurrency ceiling, full-batch completion, rejection of invalid batch/concurrency settings before records are claimed, and fallback when a custom retry policy throws or returns a negative/non-finite delay. Provider adapters use injectable clients/verifiers. A PostgreSQL event-outbox schema and migrations are checked in. The core PostgreSQL storage adapter now implements idempotent enqueue by event ID (with conflicting content reuse rejected), atomic `FOR UPDATE SKIP LOCKED` claims, database-clock due-work eligibility and expired-lease recovery, and lease-token/expiry-fenced publication, retry, and terminal updates. A transaction-bound factory allows event enqueue to share a caller-owned persistence transaction. Bounded published-event replay is now implemented with keyset pagination over `(published_at, id)`, opaque cursors, cursor validation, deterministic timestamp/ID comparison, and PostgreSQL integration coverage. Each replay page exposes a checkpoint cursor for its last event, including the final page. Durable per-consumer checkpoints now use revision compare-and-set with a transaction-bound PostgreSQL adapter so projection writes and checkpoint advancement can commit atomically; concurrent/stale advances return a retryable conflict. An immutable `event_log` is appended atomically with outbox enqueue, backfilled from existing outbox rows, replayed independently of delivery state, and pruned through bounded batches with an explicit retained-from watermark and expired-cursor error. The append clock is serialized through a singleton row to guarantee commit-order cursors; this is a correctness-first global contention point requiring future load validation. Domain-owned Drizzle repository adapters remain outstanding. CI provisions PostgreSQL and applies migrations before tests. PostgreSQL integration queries that use JSONB operators bind native objects/arrays rather than pre-serialized strings; the adapter documentation and Organization/Workspace audit-history tests enforce this distinction.

- Inventory current dependencies on `@neuron/*` and other workspace packages.
- Add a typed `packages/api-client` where the current API client package does not provide the required stable contract.
- Implement core adapters around API transport, authentication, persistence, realtime/event transport, and other required workspace package APIs.
- Keep generic SQL execution separate from domain-owned repository contracts; do not promote legacy workflow/workspace semantics into core.
- Keep browser and server adapter exports separate.
- Acceptance: only `modules/core` adapter code imports workspace packages; domain modules and apps do not.

### FND-013 — Add automated dependency-boundary checks

- Status: **In progress (static and compilation-graph enforcement implemented; computed runtime imports reachable from module client entry points fail closed with source diagnostics)**. CI checks module manifests, README/public exports, sibling-domain imports, provider-package isolation outside core, private module paths, package-to-module imports, web/API facade entry points, cross-package relative source imports, module file/package cycles, and statically reachable server-only dependencies from module client entry points. The Next.js client webpack compilation inspects its resolved module graph and fails the build when server-only packages, Node built-ins (including subpath exports and webpack external forms), server adapters, or server workspace source enter browser chunks; issuer-chain diagnostics identify the importing path. Dedicated positive/negative fixtures run in CI, and the production Next.js build executes the guard against its actual client compilation. The Next.js build also performs its own TypeScript validation; `ignoreBuildErrors` is not enabled. Computed runtime imports reachable from a module client entry are rejected by the static checker; framework-generated chunks remain covered by the webpack graph guard.

- Add a deterministic boundary checker to the repository's validation pipeline.
- Inspect the resolved Next.js client webpack module graph during production builds; reject server-only packages, Node builtins, server adapters, and server workspace source, and include issuer-chain diagnostics.
- Exercise the boundary classifier and webpack plugin with positive/negative fixtures in CI.
- Enforce: domain modules cannot import sibling modules; only core adapters can import workspace packages; packages cannot import modules; `apps/web` may import Clarity-owned code only through `modules/application/web`; `apps/api` business operations can only enter through `modules/application/api`.
- Reject direct `apps/web` imports of any domain module, `modules/core`, or workspace package (including `packages/ui` and `packages/api-client`). Allow only app-local imports and the framework/runtime dependencies required by the Next.js shell.
- Reject statically resolvable cross-package relative imports, server-only workspace dependencies reachable from module client entry points, circular module dependencies, and private module-path imports.
- Treat the graph checker as static analysis: computed imports and final framework-generated browser chunks require separate verification.
- Acceptance: negative fixtures intentionally violating each rule fail CI; approved imports pass; checks run in clean checkout; generated browser bundles are separately inspected before foundation exit.

## Phase 2 — Application facades and frontend extraction

### FND-020 — Establish the web application facade

- Implement `modules/application/web` as the sole business-logic entry point for `apps/web`.
- Import each domain module's public registration contract and wire it through the generic module registry/port/event contracts in `modules/core`; do not let domain modules import or invoke peers.
- Keep application composition free of domain rules.
- Expose typed operations, query options, event subscriptions, and commands needed by the UI.
- Acceptance: web routes/components contain presentation and interaction only; all business data and operations are obtained through application/web.

### FND-021 — Extract authentication and session ownership

- Move auth use cases, session lifecycle, permissions context, and auth-related state/query definitions into `modules/authentication`.
- Wrap current auth provider packages behind core adapters.
- Keep route guards and page rendering in the web/API shells.
- Acceptance: neither app nor another domain module imports the auth package directly; auth module tests cover session and permission behavior.

### FND-022 — Extract organization and workspace domains

- Status: **In progress**. Organization and Workspace modules, role/action policies, persisted membership access adapters, application-scoped Project listing, and migration/backfill are implemented. Both domains support invitation issuance, revocation, verified-email acceptance, seven-day expiry, SHA-256 token-digest persistence, and serialized pending-invitation replacement. Both issuance services validate expiry timestamps and the generated URL-safe bearer-token/SHA-256 digest pair before persistence, with safe failure paths covered by unit tests. Workspace invitation acceptance atomically creates the required Organization Member and Workspace membership. Organization membership role changes, removals, and ownership transfer use authenticated persisted authorization; ownership transfer locks the Organization row and demotes the current Owner before promoting the target to preserve the single-Owner invariant. The API application exposes Organization and Workspace membership/invitation operations, derives actor identity from provider authentication, resolves management roles from persisted membership, and requires provider-verified email for invitation acceptance. Organization directory member and invitation collections now use independent bounded keyset pagination (default 50, maximum 100), with validated opaque next cursors and role-based invitation visibility. Organization discovery continuation cursors now bind to the normalized search filter; attempts to continue a page under a different filter are rejected before authentication or persistence, while pre-search cursors remain valid for unfiltered pagination. Organization member and pending-invitation continuation cursors now bind to their respective normalized search and role filters, rejecting filter changes before authentication or database access while retaining legacy unfiltered cursor compatibility. Real-PostgreSQL lifecycle coverage now traverses both member and invitation cursor pages and rejects filter changes; a second-tenant application integration case verifies that an Organization Owner cannot read, rename, invite, mutate membership, transfer, or delete another Organization, and that denied operations leave persisted state unchanged. Invitation lifecycle events and membership mutation events for both domains are appended to the PostgreSQL outbox and immutable event log in the same transaction as the domain write. Workspace membership events cover creation, role changes, and removal; Organization membership events cover role changes, removal, and ownership transfer. Audit payloads exclude invitation email addresses and bearer tokens, and an audit append failure aborts the mutation. Organization invitation acceptance and revocation now have a PostgreSQL race test proving that concurrent operations serialize to exactly one terminal transition, with membership state and immutable audit history matching the winner. Directory filter and cursor validation now rejects malformed or mismatched page state before authentication as well as before persistence. The shared PostgreSQL outbox now binds parsed JSON values to `::jsonb` (instead of JSON text, which PostgreSQL stores as a scalar string); outbox and history readers retain compatibility with legacy serialized object/array payloads. A CI run confirmed the JSONB binding fixes and exposed one stale Organization invitation integration assertion: acceptance correctly produces three durable audit events (invitation issued, membership created, invitation accepted), while the test expected only the two acceptance-time events. The assertion now covers all three events and verifies that pending-invitation replacement emits both the prior invitation revocation and replacement issuance events. CI run #1547 passed against commit `ca6653d`, verifying the corrected invitation audit lifecycle coverage. Trusted invitation email delivery remains outstanding. Organization and Workspace invitation repositories now expose bounded expiry maintenance: dedicated partial `(expires_at, id)` indexes include only pending invitations, matching the database-clock expiry scan and stable batch order while avoiding index entries for terminal invitations. PostgreSQL integration tests verify both index definitions. Due pending invitations are claimed with `FOR UPDATE SKIP LOCKED`, transitioned using the PostgreSQL clock, and audited atomically in batches of at most 500. The server-only application module now exposes `createPostgresInvitationExpiryMaintenance(persistence)`, a bounded worker operation for deployment schedulers. It processes Organization and Workspace batches sequentially, defaults to 100 rows per domain, caps each at 500, reports per-domain/total counts, validates input, short-circuits on structured failures, and sanitizes unexpected exceptions. It deliberately does not start in-process timers or run on user requests; deployment-specific scheduling, scheduler authentication, and alerting remain outstanding. PostgreSQL integration tests cover Organization ownership invariants, membership audit history, invitation lifecycle, Workspace tenant constraints, Project authorization across Organization boundaries (including Organization administration without Workspace content membership), invitation acceptance atomicity, and scoped mutations. Application-composition coverage now verifies persisted-role denial for Organization invitation issuance and Workspace Editor invitation issuance, including the absence of persistence writes on denial. Workspace access adapter coverage rejects malformed persisted Workspace identifiers, blank/padded actor and scope identifiers before queries, and propagates database failures without treating them as missing access. Organization access adapter coverage rejects blank/padded Organization and actor identifiers before querying. Application-composition tests also verify Organization Admin invitation issuance of Workspace Admin roles. The core outbox dispatcher now bounds concurrent transport/acknowledgement work to prevent unbounded fan-out, with regression coverage for configured limits and invalid configuration. The latest authorization and dispatcher changes are committed; CI run #1568 passed against commit `b39ddbd`, including package build, typecheck, lint, migrations, and tests. Broader end-to-end cross-tenant API scenarios and provider-neutral invitation delivery with encrypted recoverable token material remain outstanding. A provider-neutral `SecretEncryptionPort` contract defines versioned ciphertext envelopes, stable key IDs, tenant/resource/purpose/expiry associated data, historical-key decryption, and rewrapping under the active key. Core now includes a real Node.js AES-256-GCM adapter with strict envelope validation, fresh nonces, authenticated metadata/context, historical-key reads, active-key rewrap, and fail-closed key lookup. The adapter now enforces the authenticated expiry on encryption, decryption, and rewrap, with an injectable clock for deterministic expiry tests; expired ciphertext is rejected before historical-key lookup. Its injected key-provider interface is ready for a managed KMS/HSM integration; no KMS vendor, durable invitation-intent store, or delivery worker has been selected or implemented. The existing shared AES-256-GCM utility still uses a single `ENCRYPTION_KEY` and must not be used for durable token recovery. Core has a provider-neutral encrypted delivery-intent repository and lease-based dispatcher, backed by migration 0010. Organization and Workspace invitation issuance now encrypts recipient/token payloads with the context-bound `SecretEncryptionPort` and inserts the ciphertext intent in the same transaction as the invitation and audit event; replacement, revocation, acceptance, expiry and tenant deletion cancel intents transactionally. Application composition exposes a PostgreSQL delivery-worker factory, supervisor and aggregate health reader. PostgreSQL integration tests cover ciphertext-only persistence, real AES-256-GCM issuance/decryption, transaction rollback, claims, lease recovery/fencing, tenant-scoped cancellation, retry exhaustion and multi-tenant fairness. The dispatcher revalidates lease ownership before decryption and transport, uses intent IDs as transport idempotency keys, applies bounded exponential retry and dead-letters terminal failures. Remaining: an approved idempotent mail transport, managed KMS/HSM key provider, key rotation operations, and deployment-owned worker scheduling, authentication and monitoring.

- Create `modules/organization` and `modules/workspace` with isolated domain rules, membership/access contracts, query definitions, and state where needed.
- Implement the initial role vocabulary: Organization Owner/Admin/Member and Workspace Admin/Editor/Viewer.
- Define the role-to-action matrix, owner-only operations, invitation behavior, and how organization administration interacts with workspace membership before enforcing permissions.
- Projects inherit the workspace role. Do not add project-specific roles, ACLs, or membership overrides in the initial model.
- Keep cross-domain coordination in application composition through core contracts.
- Acceptance: modules do not import each other; project access resolves through workspace membership; role changes affect all projects in the workspace; tenant-isolation and negative authorization tests pass.

### FND-023 — Extract projects and Assembly authoring state

- Create `modules/projects` and `modules/assemblies`.
- Move project metadata/revisions and Assembly draft operations into their owning modules.
- Keep canvas layout separate from executable Assembly semantics.
- Each module owns its TanStack Query keys/options/mutations and local state.
- Acceptance: no project or Assembly domain logic remains in apps/web providers/hooks or apps/api controllers; revision conflicts are tested.

### FND-024 — Establish capability and catalogue domains

- Create `modules/capabilities` and `modules/catalog`.
- Define versioned Capability catalogue contracts, trust metadata, input/output schemas, and publishing boundaries. Assembly metadata may be represented as a standalone project/build artifact, but not as a nested composition primitive.
- Keep Xiron Capability Runtime package identity distinct from a visual Capability entry.
- Do not add reusable Assembly nesting, subassembly nodes, flattening, expansion, or wrapper Capability logic. This work remains blocked on native Xiron nested-Assembly support and a separate architecture review.
- Acceptance: editor/application consumers use Capability catalogue contracts; no catalogue module imports an Assembly/project implementation; no subassembly behavior exists.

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
- Acceptance: API route tests exercise the application facade with fakes; no route imports database repositories or Xiron internals.

## Phase 4 — Runtime-provider and event integration foundation

### FND-040 — Define the Assembly document contract

- Define a versioned Clarity Assembly draft contract and a separate editor-layout contract.
- Map typed invocations, parameters, bindings, conditions, and results to the selected provider's executable artifact contract through a versioned compiler adapter.
- Record the exact provider compatibility/version range for each supported build.
- Acceptance: valid draft fixtures build into reproducible immutable runtime artifacts; invalid mappings produce structured diagnostics; editor layout does not affect the build hash.

### FND-041 — Implement the provider-neutral runtime port and initial adapter

- Implement a typed provider-neutral core port and one replaceable adapter around the documented public API contract of the selected initial runtime. Xiron is the first adapter, not the application contract.
- Support artifact validation/build, registration, provider-scoped artifact addressing, execution, event history/streaming, result retrieval, cancellation, and signals only where supported by the selected provider's pinned contract.
- Explicitly exclude nested Assembly/subassembly composition and all emulation strategies until the selected runtime's native nested-artifact support is released and reviewed.
- Do not copy Xiron Go implementation code or reproduce N.O.R.E. execution semantics in Clarity.
- Acceptance: a contract integration test builds, registers, executes, streams, and retrieves the result of one minimal artifact against a pinned provider revision.

### FND-042 — Define real-time event contracts

- Separate agent-session events, project revision/change events, and normalized runtime execution events.
- Define event IDs, cursors, sequence ordering, replay, reconnect, idempotency, and client projection behavior.
- Acceptance: a reconnecting client can resume from a cursor without losing or duplicating a committed project revision or execution event.

### FND-043 — Implement Eve behind the AgentService port

- Define the stable, framework-neutral `AgentService` contract in core.
- Implement the selected Eve integration in a server-only adapter; no other module or app imports Eve SDK types.
- Expose typed, permission-checked tools for project context, Capability discovery, revision-aware Assembly edits, runtime-provider validation/build, GitHub, and deployment operations.
- Keep agent-session events distinct from project-change and normalized runtime execution events; require base revisions for writes and approval for configured high-impact operations.
- Acceptance: port contract tests pass with a fake implementation; Eve adapter integration tests cover tool lifecycle, authorization, stale-revision rejection, and approval gates; no Eve import escapes the adapter.

### FND-044 — Establish one GitHub repository per project

- Define the GitHub connection and synchronization contract in core.
- Enforce a one-to-one Project-to-repository relationship; each project receives one dedicated repository.
- Support organization-level GitHub App authorization while preserving project-specific repository identity, branch, commit, revision, and sync/conflict state.
- Do not implement monorepository mode or multiple repository layouts in the foundation.
- Acceptance: integration tests prove that a repository cannot be attached to multiple projects and that independent project sync states do not collide.

### FND-045 — Deliver the first shared managed runtime provider

- Define the deployment target contract around a managed initial runtime provider behind an authenticated gateway. Xiron may be the first implementation; keep the gateway and tenant mapping provider-neutral. Do not provision one VM/VPS per Clarity project.
- Route project operations through the Clarity API/gateway. Derive tenant and project identity from trusted server-side auth context, authorize each operation, and map projects to isolated provider-scoped artifact identities. Never expose a raw unauthenticated Xiron endpoint or service credential to the browser.
- Permit one shared runtime provider process only after integration tests prove tenant isolation across registration, execution, events, results and administration; concurrent execution safety; and persistence across restarts. If the pinned provider contract cannot prove this, use isolated runtime instances behind the shared control plane rather than unsafe in-process multi-tenancy.
- Select a storage provider documented by the pinned Xiron revision for runtime state. The upstream architecture documents PostgreSQL but explicitly marks PostgreSQL parity unverified without a test DSN; gate production use on integration, backup/restore and restart tests. Use managed PostgreSQL for Clarity data. Treat local service filesystems as ephemeral; do not claim that in-memory executions resume automatically after restart unless the pinned provider contract guarantees it.
- Provide health/connectivity checks, server-side credentials, a documented reference deployment and an operational smoke test. Render plus Neon is the initial low-cost reference; free compute is prototype-only when cold starts and availability limits are acceptable. Keep provider selection replaceable and do not require Kubernetes, a multi-node control plane or unsupported remote/container Capability Runtime features.
- Acceptance: a clean managed runtime service can be connected through the gateway, validate/build/register/execute a minimal Assembly, isolate two projects under concurrent execution, preserve durable records through a restart, and pass negative tests proving that one project cannot inspect/control another project's data or executions. Deployment docs state the selected tier's availability and persistence limitations.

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

- Switch project build/deploy/execute paths through the provider-neutral runtime port; Xiron is one selectable adapter, not a domain dependency.
- Remove old Runtime/node package dependencies from active app paths only after parity and migration checks pass.
- Preserve an import/compatibility tool only if a documented migration requires it; do not maintain old execution behavior.
- Acceptance: no active production path imports the old Runtime or node executor; representative legacy projects have a verified migration/export path.

### FND-053 — Foundation exit review

- Run clean-install build, typecheck, lint, tests, boundary checks, adapter contract tests, and theme/accessibility checks.
- Verify server/client package separation, tenant authorization, revision concurrency, and Xiron compatibility.
- Reconcile docs with the code and remove temporary migration adapters that are no longer needed.
- Acceptance: architecture review approves the boundary graph; all critical checks pass; only then is feature backlog creation authorized.

## Foundation exit criteria

- `apps/web` imports Clarity-owned workspace code only from `modules/application/web`; no domain module, core module, or workspace package is imported directly.
- `apps/api` imports application operations only from `modules/application/api`.
- Domain modules have no direct sibling-module imports; application composition wires public registrations through core.
- Only core adapters import workspace packages.
- Organization and workspace role behavior is server-enforced; projects inherit workspace access without project-specific overrides.
- Packages do not import modules.
- Each module owns its state and TanStack Query implementation where relevant.
- Domain data/business logic has been removed from both app shells.
- The selected runtime provider handles executable artifact compilation and execution; no subassembly logic exists before native Xiron support.
- Eve is isolated behind the `AgentService` port; GitHub has one repository per project; the shared managed Xiron service is protected by tested tenant isolation and durable persistence.
- Both dark and light themes have been verified for all UI surfaces.
- Boundary rules are enforced by CI and have negative tests.

This file deliberately does not contain future product feature tickets. Once the foundation passes, create a separate feature backlog from the approved vision and architecture.

### Durable invitation delivery integration update

- Organization and Workspace issuance now optionally encrypts recipient/token payloads using `SecretEncryptionPort`, binding tenant, invitation ID, resource type, purpose and expiry into authenticated context.
- When configured, ciphertext intent creation shares the invitation and audit PostgreSQL transaction; API receipts omit bearer tokens. Without an encryption provider, legacy one-time token receipts remain available for compatibility.
- Replacement, revocation, acceptance and expiry cancel pending/leased delivery intents in the corresponding domain transaction. The application exposes an explicitly invoked PostgreSQL worker factory requiring an injected idempotent transport. The dispatcher processes batches with bounded configurable concurrency (default 5, maximum 20), revalidates lease ownership before decrypting and again immediately before sending, and returns per-outcome counts.
- Production requirements remain: managed KMS/HSM key provider, approved mail transport, scheduler/monitoring, and target-deployment integration tests. Do not enable delivery mode without those providers.


### Invitation delivery operational visibility

- Added a read-only PostgreSQL health reader for aggregate pending, leased, delivered, failed, cancelled and expired counts plus oldest pending/leased queue ages.
- Exposed it through the server-only application maintenance facade. Results intentionally exclude tenant IDs, recipient addresses, ciphertext and bearer tokens.
- Scheduler authentication, alert routing, provider selection and deployment-specific thresholds remain deployment-owned until selected.

- Corrected the health-reader metric contract to describe leased age as intent age since creation; the schema does not persist a lease-start timestamp, so it must not be presented as lease duration.


- CI run #1607 identified an invitation-delivery payload validation regression: the email regex excluded the literal character `s` rather than whitespace, causing valid addresses such as `person@example.com` to be dead-lettered. Corrected the validator, bounded recipient addresses to 320 characters, and added regression coverage for valid multi-label domains, whitespace, CRLF header injection, oversized addresses and malformed base64url tokens.

- The invitation delivery dispatcher now renews the active, lease-token-fenced claim immediately before the provider side effect. PostgreSQL renewal rejects expired or stale leases and refreshes the lease window using the database clock; a worker that loses the fence records the intent as skipped and does not contact the provider. This narrows the decrypt-to-send lease-expiry window but does not replace provider idempotency for requests longer than the renewed lease.

- Enforced the invitation-delivery retry ceiling inside the atomic PostgreSQL claim query. Expired leases and pending intents at the configured attempt limit are terminalized before candidates are claimed, preventing repeated external sends after worker crashes from bypassing dispatcher-side retry checks. Added PostgreSQL integration coverage for exhausted-intent terminalization and claim exclusion.


### Invitation delivery queue diagnostics

- Extended the aggregate health reader with ready-pending count, expired-lease count, retry-ceiling dead-letter count, and oldest failed-intent age. All values are calculated with PostgreSQL's clock and remain aggregate-only; no tenant, invitation, recipient, ciphertext or token data is returned.
- Corrected the PostgreSQL delivery integration fixture to pass the required configured `maxAttempts` value when reclaiming an expired lease.


### Event outbox retry ceiling

- Added a bounded configurable event-outbox attempt budget (default 8, maximum 20) and passed it from the dispatcher into PostgreSQL claims.
- The atomic claim statement terminalizes pending or expired-lease events that have exhausted the budget, clears lease state, and excludes them from claims. The database remains the authority, so worker restarts cannot bypass the retry ceiling.
- Added dispatcher contract tests and PostgreSQL integration coverage for terminalization, including pending work whose retry availability is still in the future.


### Event outbox operational visibility

- Added a server-only PostgreSQL health reader for aggregate pending, processing, published and failed counts, runnable pending work, expired leases, retry-ceiling failures, and oldest pending/processing/failed ages.
- Exposed the reader through the application maintenance facade. The query returns aggregate metrics only and does not select event IDs, payloads, correlation IDs or tenant data.
- Deployment integrations remain responsible for authenticating and authorizing access to maintenance metrics; no public API endpoint was added.


- Event outbox claim reporting now includes the count of retry-exhausted records atomically terminalized during the current claim. The dispatcher includes these database-side transitions in `deadLettered`, including empty-claim batches; older outbox implementations remain compatible.


### Event outbox pre-publish lease renewal

- Added an optional lease-renewal operation to the durable outbox port and implemented it in PostgreSQL with the database clock, current lease token, processing-state check and unexpired-lease predicate.
- The dispatcher renews a claimed event immediately before transport publication. A stale, expired or otherwise unrenewable lease is counted as a failed dispatch and never reaches the transport.
- Added dispatcher ordering and no-publish-on-lost-lease tests, PostgreSQL adapter SQL/fencing tests, and database integration coverage for successful extension and expired-lease rejection.
- The operation remains optional for compatibility with older custom adapters; production adapters should implement renewal. Transport idempotency remains required because an external publish can outlive a lease or succeed before acknowledgement fails.


### Durable event-outbox worker composition

- Added a server-only application factory that composes the PostgreSQL event-outbox adapter, bounded dispatcher, injected event transport and explicit channel resolver.
- Exposed the worker through the application maintenance/server entry point without adding a public API endpoint, implicit timer, scheduler or provider credentials.
- Added composition-level tests covering the full claim → fenced lease renewal → transport publish → acknowledgement path and the no-publish behavior when renewal loses the lease.
- Deployment remains responsible for worker scheduling/supervision, transport configuration and authorization-safe channel routing; delivery semantics remain at-least-once.


### Transactional event-history consumer

- Added a reusable server-side replay consumer that loads a durable revisioned checkpoint, reads one bounded event-history page, applies projection changes and advances the checkpoint inside one shared PostgreSQL transaction.
- Projection handler failures and checkpoint CAS conflicts abort the page transaction; the page can then be replayed without partially committed projection writes.
- Added coverage for successful multi-event page processing, atomic checkpoint advancement, rollback on projection failure and bounded input validation.
- Consumers must keep projection writes idempotent, invoke bounded batches until caught up, and rebuild from a fresh snapshot when replay cursors expire beyond retention.


- CI correction: exported the explicit `EventOutboxDispatcher` interface from the core server entry point. The application worker factory had referenced this type before it was exported; the prior worker-composition build failed at this missing export. The dispatcher now declares the interface as its return contract.


### Event-history consumer hardening

- Validate the loaded checkpoint identity and revision invariants, and reject malformed/inconsistent replay pages before opening a projection transaction.
- Preserve structured projection and checkpoint errors across transaction rollback rather than masking them with the persistence adapter's generic transaction error.
- Convert unexpected projection exceptions to a stable sanitized retryable application error; add regression tests for error preservation, invalid replay pages and mismatched checkpoint identities.


### Event-history replay integrity and CI correction

- Corrected the stale projection-failure assertion: the consumer now returns the original structured projection error while the persistence transaction rolls back.
- Validate replay page metadata, event identity uniqueness, strictly increasing sequence positions, timestamps, cursor bounds and continuation/checkpoint agreement before opening a projection transaction.
- Reject non-advancing checkpoints and malformed empty/terminal pages to prevent replay loops and silent range loss.
- Added regression coverage for checkpoint CAS conflicts, unexpected projection exceptions, non-monotonic event positions and non-advancing page cursors.


### Bounded event-history retention worker

- Added an application maintenance operation that drains PostgreSQL event-history pruning in bounded batches under one explicit cutoff.
- Enforces batch-size and per-invocation work budgets, stops on completion or zero progress, and reports partial completion so concurrent `SKIP LOCKED` work cannot cause a busy loop.
- Preserves structured adapter failures, validates adapter results, and sanitizes unexpected exceptions.
- Exposed only through the server maintenance facade; scheduling, cutoff policy and operational alerting remain deployment-owned.
- Projection snapshot/recovery coordination remains required before production retention can safely prune history needed by lagging consumers.


### Event-history retention watermark correctness

- Fixed a replay safety gap in multi-batch retention: the previous SQL could skip locked earlier rows, delete later sequence positions and defer watermark advancement until the cutoff was fully drained. A cursor in the deleted interval could then replay successfully across a missing range.
- Pruning now serializes on the retention-state row, locks and deletes only a contiguous sequence prefix, and waits on conflicting event-row locks rather than using SKIP LOCKED.
- The persisted sequence watermark advances in the same transaction as every deletion batch, so replay rejects cursors below the new retained boundary immediately.
- Added a clock-regression guard: pruning stops before the first sequence whose recorded timestamp is at or beyond the cutoff, preserving contiguous sequence semantics even if timestamps are not strictly monotonic.
- Expanded adapter regression assertions for prefix locking and per-batch watermark advancement.


### Durable projection snapshots and atomic recovery

- Added a versioned PostgreSQL snapshot table and compare-and-set snapshot port. Stored state is bounded to 1 MiB and tied to a replay cursor and schema version.
- Added snapshot capture callbacks that read projection state inside the same transaction after locking and revalidating the committed checkpoint. Capture also holds the retention watermark stable while validating the replay cursor, and snapshot writes are fenced by snapshot revision.
- Added recovery orchestration that rejects missing/unsupported/expired snapshots, holds the retention watermark stable during cursor validation, restores projection state and repositions the durable checkpoint in the same transaction. Restore failures and checkpoint conflicts roll back the operation.
- Application owners must supply projection-specific state capture and replacement restore logic. Snapshot schema upgrades remain explicit and old snapshot data is never silently coerced.

- Corrected the retention boundary comparison so a consumer checkpoint immediately preceding the first retained event remains resumable. A cursor is expired only when it precedes `retained_from_sequence - 1`; this is required for valid snapshots taken just before retention advances.

- Serialized replay application, snapshot capture and snapshot restore with a shared transaction-scoped PostgreSQL advisory lock per consumer. This prevents concurrent rebuild/capture from interleaving with projection writes and checkpoint movement; separate consumers remain independent.


- Closed a snapshot lifecycle race: capture now reads the current snapshot revision inside its locked transaction, and restore loads the snapshot only after acquiring the shared per-consumer advisory lock. This prevents stale pre-lock reads from overwriting or restoring state that changed while waiting for another lifecycle operation.


### Durable projection rebuild coordination

- Added a PostgreSQL-backed rebuild lifecycle record per event consumer with atomic lease acquisition/reclamation, database-generated fencing tokens, bounded lease renewal, durable replay cursor and batch/event counters, and fenced terminal completion/failure transitions.
- Persisted only aggregate operational state and a sanitized error code; projection payloads, tenant data and event bodies are not copied into rebuild metadata.
- Added database constraints and adapter regression coverage for lease ownership, expiry, fencing, progress accounting, terminal transitions and malformed state. A full application runner still needs to compose this lease with snapshot restoration and bounded event replay; expired in-flight rebuilds can be safely re-acquired but automatic resume policy remains to be implemented.


- Added bounded projection rebuild orchestration: new consumers restore a compatible snapshot, interrupted consumers resume from the durable checkpoint, replay transactions are fenced by the active lease token, and lease progress is reconciled after crashes. Scheduling cadence, alert thresholds and deployment supervision remain deployment-owned.


### Application-level projection rebuild operations

- Corrected lease validation placement: snapshot capture remains independent of rebuild leases, while snapshot restoration validates the active token inside its transaction.
- Added an application composition factory wiring PostgreSQL history, checkpoint, snapshot and rebuild-lease adapters into the resumable worker. Projection-specific snapshot replacement and event application remain injected transaction callbacks.
- Added aggregate-only rebuild health metrics for lifecycle counts, expired leases, oldest running/failed ages and total replay progress. The query does not select consumer IDs, replay cursors or lease tokens.
- Deployment retains responsibility for scheduling, authenticated health exposure, alert thresholds and explicit snapshot schema migration policy.


- Added PostgreSQL-backed rebuild coordination integration coverage for concurrent lease acquisition, expired lease reclamation, fencing-token rotation, progress preservation, terminal generation reset and aggregate health reporting.

### Projection rebuild worker contract hardening

- Validate the acquired lease identity, running state and fencing token before using it.
- Revalidate checkpoint identity, revision and cursor shape after snapshot restoration; do not allow malformed restored checkpoint state to enter replay.
- Reject malformed replay summaries, including missing continuation metadata, unsafe counts, pages larger than the requested bound, oversized cursors and non-advancing checkpoint revisions.
- An empty replay page must exactly match the current durable checkpoint and report no further work. Invalid adapter output fails the rebuild under the active fencing token instead of being treated as successful completion.
- Regression tests cover malformed continuation metadata and page-size violations. CI is the execution gate for the repository-level build, type, lint, migration and test suites.

### PostgreSQL-backed Projects access and application wiring

- Added a Projects-owned PostgreSQL adapter over the existing `workflows` table, mapping persisted workflow identity/name/Workspace ownership into the Project access contract.
- The query is constrained to the authenticated actor's persisted Workspace membership IDs supplied by application composition; it does not rely on workflow creator ownership as an authorization substitute.
- Bound and validated Workspace UUID scopes (non-empty, unique, maximum 500), decoded database rows defensively, and sanitized persistence failures.
- Wired the adapter as the default `createApiApplication` project-access implementation while preserving explicit adapter injection for tests and alternate deployments.
- Added adapter tests for scope enforcement, invalid rows and error sanitization, plus application composition coverage for default wiring.
- No UI/theme changes and no database migration were required; this uses the existing `workflows.workspace_id` foreign-key scope.


### Workspace-authorized Project lifecycle persistence

- Added a Projects-owned PostgreSQL command adapter using the existing `workflows` table; no speculative schema fields or migration were introduced.
- Project creation, metadata updates, and lifecycle transitions require a persisted Workspace Admin/Editor membership at the repository boundary. The membership row is held with `FOR SHARE` for the mutation transaction so concurrent membership removal cannot race the write.
- Added explicit lifecycle transition rules and synchronized the legacy `is_active` column with `workflow_status`.
- Wired authenticated project create/update/transition operations through application composition while retaining injectable ports for alternate deployments and tests.
- Added command-adapter coverage for membership authorization, metadata updates, null description semantics, lifecycle transitions, invalid transitions, and sanitized transaction failures, plus application composition coverage.
- Existing UI/theme remains unchanged; no migration was required.

- Authorization refinement: project archival maps to the Workspace `delete-project` action and is restricted to Workspace Admins; draft/active editing and restoration remain available to Workspace Admins and Editors.


### Optimistic concurrency for project mutations

- Project mutation receipts expose the exact PostgreSQL `updated_at::text` value as an opaque `updatedAt` version token.
- Metadata updates and lifecycle transitions require `expectedUpdatedAt`; their SQL writes use timestamp compare-and-swap predicates so stale editor tabs cannot silently overwrite newer changes.
- Stale writes return the stable `PROJECT_VERSION_CONFLICT` result; invalid/missing version tokens are rejected before persistence.
- Application operations forward the expected version, and adapter/application tests cover version propagation, SQL predicates, and stale-write conflicts for both metadata and lifecycle changes.
- Reuses the existing timestamp column; no schema migration or UI/theme change is needed.


### Optimistic concurrency for project mutations

- Project list and mutation receipts expose the exact PostgreSQL `updated_at::text` value as an opaque `updatedAt` version token.
- Metadata updates and lifecycle transitions require `expectedUpdatedAt`; their SQL writes use timestamp compare-and-swap predicates so stale editor tabs cannot silently overwrite newer changes.
- Stale writes return the stable `PROJECT_VERSION_CONFLICT` result; invalid/missing version tokens and malformed persisted timestamps are rejected.
- Application operations forward the expected version, and adapter/application tests cover version propagation, SQL predicates, and stale-write conflicts for both metadata and lifecycle changes.
- Reuses the existing timestamp column; no schema migration or UI/theme change is needed.


### Authenticated project detail reads

- Added a Projects access-port operation and PostgreSQL implementation that returns persisted project description, lifecycle status, creation timestamp and update-version token.
- Detail retrieval joins `workflows` to `workspace_memberships` in the same SQL statement and accepts all persisted Workspace roles (Admin, Editor, Viewer); missing and unauthorized projects share one response to avoid existence disclosure.
- Added the authenticated application `getProject` operation and public API type export.
- Added adapter coverage for returned configuration fields and membership SQL, inaccessible-project behavior, and application coverage for authentication and port delegation.
- Uses existing workflow and membership columns; no migration or UI/theme change.


### Lifecycle-aware project metadata protection

- Project metadata updates now reject archived projects with the stable `PROJECT_ARCHIVED` result; an authorized restore transition is required before metadata can change.
- The check runs after the project row lock and Workspace membership lock, so it observes the same serialized project state used by the metadata update.
- Added regression coverage asserting that even an authorized Workspace Admin cannot mutate archived metadata directly and that no UPDATE is issued.
- No schema migration or UI/theme change.


### Project persistence boundary validation

- Tightened project read and write adapters to reject actor identifiers that do not match the UUID-backed membership schema before querying PostgreSQL.
- Optimistic-concurrency tokens now require the timestamp representation emitted by PostgreSQL, preventing generic parseable date strings from being accepted as opaque project versions.
- Normalize descriptions at the persistence boundary: whitespace-only values become SQL `NULL`, while explicit `null` still clears the field and omitted update fields remain untouched.
- Added regression coverage for malformed actor IDs, date-only version tokens, and description normalization on create and update.
- No schema migration or UI/theme change.


### Project command adapter integrity and input validation

- Reconstructed the PostgreSQL project command adapter as a single valid module, removing an accidental trailing duplicate fragment and restoring the parameterized description assignment.
- Validate create descriptions before normalization so unsupported runtime values cannot be silently converted into SQL `NULL`.
- Retained Workspace membership locking, archived-project immutability, explicit lifecycle transitions, and optimistic concurrency predicates.
- Added regression coverage proving malformed description values fail before a transaction begins.
- No schema migration or UI/theme change.


### Complete Project mutation receipts

- Project create, metadata update, and lifecycle transition receipts now include the persisted `description` value alongside identity, Workspace, lifecycle status, and the exact concurrency timestamp.
- Each mutation obtains the description from its own SQL `RETURNING` clause; no follow-up read can race a subsequent edit and return a description from a different project version.
- Receipt decoding rejects malformed persisted description values. Regression coverage verifies create/update/transition SQL returns the field and the application forwards complete receipts.
- No migration, API/UI redesign, or theme change is required.


### Live Workspace authorization on project lists

- Project list SQL now joins `workspace_memberships` and filters by the authenticated actor, requiring an active admin/editor/viewer membership at the same statement snapshot.
- The bounded Workspace ID list remains a narrowing filter only; stale IDs are no longer sufficient authorization evidence after membership revocation.
- Regression coverage asserts the actor binding, membership join, role allowlist and empty result behavior. No schema migration or UI/theme change.


### Empty Workspace project scope

- Project listing now returns `success([])` without querying PostgreSQL when an authenticated actor has no Workspace memberships. Empty access is an ordinary authorization outcome, not malformed input; non-empty scopes remain UUID-validated, unique and capped at 500.


### Project access revocation consistency

- Require a current Organization membership as well as a current Workspace membership for project list and detail reads; derive the Organization through the persisted Workspace row rather than caller input.
- Enforce the same dual-membership check for project creation, metadata updates and lifecycle transitions inside each transaction, locking both membership rows with `FOR SHARE` so concurrent revocation serializes against the write.
- Added adapter regression coverage for the Organization join and dual-row lock contract. No schema migration or UI/theme change.


### Workspace administrator continuity

- Serialize Workspace Admin demotions/removals on the parent Workspace row.
- Refuse a Workspace-scoped role change or removal that would leave a Workspace without an explicit Workspace Admin; return `WORKSPACE_LAST_ADMIN_REQUIRED`. Organization-level membership revocation remains a separate cascade path.
- Preserve compare-and-swap expected-role predicates and transactional audit outbox writes for successful membership changes.


### Bounded keyset pagination for Projects

- Replaced unbounded project listing with a page contract containing items and an opaque continuation cursor.
- Added deterministic keyset ordering on `updated_at DESC, id ASC`, strict cursor decoding, a default page size of 50, a hard maximum of 100, and a one-row lookahead to determine continuation.
- Bound cursor values and limits as SQL parameters; no OFFSET scan or client-controlled SQL fragment is used.
- Recheck current Workspace and Organization memberships on every page, retaining the application facade's trusted Workspace-scope filtering.
- Added adapter and application composition regression coverage for cursor continuation, stable timestamp tie-breaking, malformed cursor/page rejection, and empty scopes. No schema migration or UI/theme change.

### CI regression corrections

- Updated Workspace membership integration assertions to the repository's typed mutation outcomes (`changed` and `not-found-or-changed`).
- Corrected the project command authorization test so its mocked transaction query records the statement while returning an empty membership result.
- Updated the default project-access composition test for actor-bound membership SQL and the bounded page contract.


### Workspace UI continuity and metadata editing

- Confirmed the Workspace overview and detail views already exist within the current dashboard navigation and component system; the recent backend work had not yet wired its newer domain/application APIs into those screens.
- Added an Edit Workspace action to the existing Workspace action menu, using the established DialogWrapper, Input, Textarea, Label, Button, semantic theme tokens and toast behavior.
- Added authenticated metadata update handling to WorkspaceProvider. It validates duplicate names, persists through the existing PATCH client, and updates local state only after a successful server response.
- Preserved and passed the existing Workspace description into the edit form, including support for clearing it.
- Corrected the remaining PostgreSQL Workspace integration assertion to expect the typed `changed` mutation outcome.
- No new navigation style, theme tokens, visual language, schema migration or new UI framework was introduced.


### Organization read-model and UI integration status

- Added authenticated application read operations for listing Organizations and loading a scoped Organization directory.
- Organization discovery is joined to persisted membership; directory queries are tenant-scoped and return persisted roles and timestamps.
- Pending invitation details (including invitation email) are queried only for persisted Organization Owners/Admins. Members can read the member directory without seeing invitation data.
- The web transport, Organization settings/navigation UI, human-readable member identity projection, Organization metadata mutation, and Workspace directory integration remain on hold pending explicit API transport and identity/profile decisions. Existing Organization mutation services (membership changes, invitations, ownership transfer) are already available in application composition but are not yet exposed through HTTP/UI.


### Organization API transport composition

- Fixed the Organization directory role contract by rejecting authorization contexts without a confirmed persisted membership role before returning directory data.
- Composed the provider-neutral API application once during Express startup using the Supabase token verifier, PostgreSQL persistence adapter and PostgreSQL Workspace access adapter.
- Added authenticated Organization HTTP routes for discovery, directory reads, member role changes/removals, ownership transfer, invitation issue/revoke and verified-email invitation acceptance.
- Added strict request schemas and centralized application-error to HTTP-status mapping. Actor IDs and roles are never accepted as trusted request identity.
- Kept the existing dashboard UI/theme unchanged; Organization UI remains pending API deployment verification and an identity/profile projection.


### Organization HTTP transport contract coverage

- Added HTTP-level route tests for missing bearer credentials, verified bearer forwarding, strict invitation payload rejection and membership role-change delegation.
- Kept persisted-row decoding failures mapped to server errors rather than misclassifying them as invalid client requests.


### Application-boundary correction for API composition

- Moved production infrastructure selection into `@repo/application/api` through `createDefaultApiApplication`.
- Removed direct core/workspace infrastructure imports and dependencies from the Express API app; it now imports only the application API facade for domain composition.
- Kept PostgreSQL persistence, Supabase token verification and Workspace access adapter wiring behind the application composition boundary.


### Organization settings mutation

- Added an Owner/Admin-authorized Organization rename operation with strict input validation and optimistic concurrency using the persisted `updated_at` value.
- Organization metadata updates and the versioned `organization.metadata-updated.v1` event are committed in the same PostgreSQL transaction; failed audit enqueue rolls back the rename.
- Exposed the operation through `PATCH /api/v1/organizations/:organizationId` and documented the HTTP contract.
- Added application tests for successful audited rename and Member denial before transaction start.

 
### Organization directory query performance

- Added composite cursor indexes matching member keyset ordering `(organization_id, created_at ASC, user_id ASC)` and pending-invitation ordering `(organization_id, created_at DESC, id ASC)`.
- The invitation cursor index is partial on `status = 'pending'`, keeping accepted, expired and revoked records out of the directory access path.
- Updated the Drizzle schema and migration snapshot/journal together with the SQL migration so generated schema metadata and deployed database state remain aligned.
- No UI/theme changes; Organization UI remains on hold pending a supported identity projection and end-to-end deployment verification.

 
### Organization identity projection

- Added `organization_user_profiles` as a provider-synchronized read model, populated and maintained by an `auth.users` trigger.
- Profile lifecycle covers identity creation, email confirmation, metadata changes, and provider identity deletion.
- Organization directory pages now batch-load display name/avatar data; verified email is selected only for Owners/Admins and is never returned to ordinary Members.
- Enabled RLS on the profile projection without browser/client policies; access remains behind the trusted API persistence layer.
- Added application privacy tests and PostgreSQL integration coverage for synchronization, verification state, metadata updates, and deletion.
- Existing UI/theme unchanged. Profile-backed UI remains on hold pending full CI and deployment validation.


### Organization profile metadata normalization

- Hardened provider metadata extraction to read the `auth.users.raw_user_meta_data` JSON object directly, with empty-value-aware display-name fallbacks (`full_name`, `name`, `display_name`, `preferred_username`).
- Restricted projected avatar URLs to absolute HTTP(S) values from `avatar_url` or `picture`; unsafe schemes and malformed metadata shapes are omitted before directory consumers receive the value.
- Applied the same normalization to existing-user backfill and future identity-trigger updates so the projection does not diverge by lifecycle path.
- Extended PostgreSQL integration coverage to verify the identity metadata fixture is persisted, fallback precedence works, and scriptable avatar schemes are rejected.
- No UI/theme changes. The original CI regression remains subject to a fresh CI run after this correction.


### Auth metadata storage compatibility correction

- Root-caused the CI profile-projection regression: the legacy auth baseline had an existing text-backed `auth.users.raw_user_meta_data` column, so `ADD COLUMN IF NOT EXISTS ... jsonb` did not change its type. PostgreSQL therefore returned serialized JSON text to the trigger rather than a JSONB object, leaving extracted display fields null.
- Updated migration `0014` to convert existing metadata values to JSONB before trigger creation and set a JSONB empty-object default. Existing JSONB Supabase columns remain compatible.
- Added an integration assertion for the persisted PostgreSQL column type before validating provider metadata projection.

 
### Organization creation and deletion lifecycle

- Added authenticated Organization creation with strict name validation, a transactional initial Owner membership, and a versioned creation event committed through immutable event history/outbox in the same transaction.
- Added Owner-only Organization deletion with a parent-row serialization lock and an in-transaction Owner recheck to prevent stale authorization after ownership transfer.
- Personal Organizations are explicitly non-deletable. Organizations with dependent Workspaces are rejected until those resources are handled; the parent-row lock serializes the check against concurrent Workspace creation through the Organization foreign key.
- Successful deletion and its audit event are atomic; dependent invitations/memberships are removed only through the Organization's existing cascade constraints.
- Added application composition and HTTP transport tests for creation, initial Owner assignment, audit writes, Personal Organization protection, Workspace dependency blocking, and authenticated delegation.
- Added POST /api/v1/organizations and DELETE /api/v1/organizations/:organizationId; no UI/theme changes.

 
### Organization lifecycle integration hardening

- Corrected the PostgreSQL profile integration fixtures to pass JSONB objects as objects through the postgres.js driver instead of pre-serializing them into JSON strings. The database trigger now receives the same JSON object shape used by provider-backed metadata.
- Hardened Organization deletion ordering: reject remaining Workspaces, remove dependent invitations, remove memberships, then delete the Organization and append the audit event in one transaction.
- Added real PostgreSQL application-facade integration coverage for Owner creation, Workspace dependency blocking, invitation/membership cleanup, and durable creation/deletion outbox events.


### Organization profile avatar fallback correction

- Added migration `0015_organization_profile_avatar_fallback` without rewriting migration `0014` or its historical snapshot.
- Validate preferred `avatar_url` and secondary `picture` independently so unsafe preferred metadata cannot suppress a safe fallback.
- Repair already-projected avatar values for existing auth identities.
- Expanded PostgreSQL integration coverage for unsafe preferred URLs, unsafe secondary URLs, blank preferred values, valid secondary fallback, and update-trigger behavior.


### Organization invitation/deletion lock ordering

- Invitation acceptance now discovers its Organization without locking the invitation, locks the Organization row with `FOR KEY SHARE`, then locks and revalidates the invitation.
- This matches the parent-before-child lock order used by Organization deletion and prevents a parent/child deadlock when an acceptance races deletion.
- Added repository unit assertions for the lock sequence and a PostgreSQL integration test that holds the Organization deletion lock while acceptance attempts its parent lock, then confirms acceptance safely resolves as invalid after deletion commits.


### Organization transactional authorization hardening

- Revalidate the actor's persisted Organization membership inside membership and invitation mutation transactions; application-level role resolution is not sufficient authorization evidence for a later write.
- Acquire the Organization parent lock before actor/target membership and invitation locks to serialize mutations against Organization deletion and preserve a consistent parent-before-child lock order.
- Enforce Owner-only role changes and Admin invitation grants at the repository boundary; Admins may remove Members and manage Member invitations only.
- Add repository and PostgreSQL regression coverage for stale/non-privileged actors, and correct the invitation acceptance application mock for the parent-lock lookup sequence.
- No UI/theme changes.

### Organization settings authorization race protection

- Revalidate Owner/Admin authority inside the metadata mutation transaction after acquiring the Organization parent lock.
- Lock the actor's persisted membership before the compare-and-swap update so concurrent role changes serialize against the rename.
- Preserve the exact timestamp compare-and-swap and transactional metadata audit event.
- Add an application regression where pre-transaction access reports Owner but the transaction observes Member; no metadata update or audit event is issued.
- No UI/theme changes.

### Organization deletion: invitation delivery cleanup

- Cancel every Organization invitation delivery intent inside the Organization deletion transaction before deleting invitation and membership rows.
- Erase encrypted recipient/token payloads whenever delivery intents are cancelled, including replacement, revocation, acceptance, expiry, and resource-level cancellation.
- Clear lease tokens and expiry timestamps during cancellation so previously claimed workers lose authority.
- Extend application/PostgreSQL lifecycle coverage to verify deleted Organizations leave no active delivery intent and no retained encrypted invitation payload.
- No UI/theme changes.

### Invitation delivery terminal-state secret erasure

- Erase encrypted recipient/token payloads atomically when an intent becomes delivered, permanently failed, retry-exhausted, or expired; clear the lease in the same transition.
- Preserve ciphertext only for pending/leased work that remains eligible for another delivery attempt.
- Extend PostgreSQL integration coverage to assert retry-exhausted intents retain no encrypted payload.
- No UI/theme changes.


### Invitation delivery retry resilience

- Added bounded deterministic per-intent jitter to exponential retry scheduling, reducing synchronized provider retry bursts without introducing nondeterministic worker behavior.
- Keep the configured maximum retry delay as a hard cap and validate the jitter ratio before claiming work.
- Added dispatcher coverage for stable spread, cap enforcement and invalid configuration.


### Multi-tenant invitation delivery fairness

- Changed PostgreSQL invitation claim ordering to interleave queue positions across tenants, with a database-clock rotation bucket to avoid a fixed tenant ordering when batches are smaller than the active tenant set.
- Preserved atomic attempt exhaustion, expiry cleanup, row-level SKIP LOCKED claims and lease fencing.
- Added PostgreSQL integration coverage that queues multiple intents for several tenants and verifies the first claim round contains one intent per tenant.
- This is fair batch selection, not a per-tenant throughput quota; monitor production queue age and provider capacity before introducing explicit tenant quotas.


### Persistent invitation delivery tenant fairness

- Added migration `0016_invitation_delivery_tenant_fairness` and a Drizzle schema for durable per-tenant service timestamps.
- Reworked invitation claims to seed eligible tenant rows and lock tenants in least-recently-served order inside the same transaction as intent leasing.
- Interleave tenant queue positions so every selected tenant receives its first slot before any selected tenant receives a second; larger batches continue into later positions.
- Advance service timestamps only for tenants whose intents were actually leased, using one statement timestamp for the batch. Concurrent workers coordinate through scheduler-row locks and `SKIP LOCKED`.
- Added PostgreSQL integration coverage proving three tenants rotate across successive batch-size-one claims and that scheduler state persists.
- No UI/theme changes.


### Invitation delivery scheduler lifecycle and concurrent workers

- Implement transactional pruning of tenant fairness rows only after no pending or leased, unexpired delivery intents remain. Delayed retries and active leases retain their existing service position.
- Add PostgreSQL integration coverage for orphan pruning, retention of delayed/leased tenants, and simultaneous batch-size-one workers serving distinct tenants while preserving each tenant's remaining queue.
- Include every scheduler fixture in integration teardown.


### Strictly monotonic invitation tenant service order

- Replaced timestamp-only fairness ordering with a database-sequence-backed service ordinal. Every successful tenant claim receives a globally unique, strictly increasing ordinal, so rapid successive batches cannot tie at PostgreSQL timestamp precision and repeatedly favor the same tenant by UUID ordering.
- Backfilled existing scheduler rows in their previous timestamp/tenant order, retained timestamps for diagnostics, and moved the scheduler index to the ordinal ordering.
- Extended PostgreSQL integration coverage to assert every claimed tenant receives a distinct durable service ordinal.


### Durable worker lease heartbeat

- Keep event-outbox and invitation-delivery leases alive during long-running external provider calls, rather than renewing only immediately before the call.
- Renew at one-third of the configured lease duration with serialized heartbeat requests; stop the heartbeat when the provider operation settles.
- Treat a failed renewal as loss of the current fence and do not acknowledge or reschedule the record under the stale token.
- Add long-running transport tests for both dispatchers. Provider/consumer idempotency remains required for ambiguous outcomes and process crashes.


### Lease heartbeat timeout and fence regression coverage

- Bound each in-flight lease renewal to one heartbeat interval; treat both renewal errors and stalled persistence calls as lease loss.
- Verify both dispatchers refuse acknowledgement/retry transitions after losing the fence during provider work.
- Add focused helper coverage for failed, stalled and successful renewal behavior.


### Mandatory event-outbox lease renewal

- Made lease renewal a required EventOutboxPort capability. Every dispatcher implementation must prove ownership immediately before publishing and keep the same fenced lease alive during long-running transport work; an absent implementation can no longer silently degrade to an unrenewed lease.
- Removed the dispatcher's no-op renewal fallback and added contract-level regression coverage for unconditional pre-publish renewal.

### PostgreSQL integration test isolation

- Moved all PostgreSQL integration suites into a dedicated Vitest project with file-level parallelism disabled. Queue claims are intentionally global across tenants and tables, so concurrent integration files could consume one another's fixtures and produce false lease/fairness failures.
- Kept unit suites parallel; only database integration files are serialized. This makes the global-claim concurrency tests deterministic without changing production claim semantics.


### Consolidated worker operational health

- Added an application-level health reader that concurrently composes the existing PostgreSQL event-outbox, invitation-delivery and projection-rebuild aggregate readers.
- Added configurable age thresholds and subsystem-scoped warning/critical signals for stale backlogs, prolonged processing, expired leases and terminal failures.
- The reader fails closed with a stable sanitized error if any subsystem cannot be sampled; it never labels a partial snapshot healthy and does not expose tenant, event, invitation-secret, consumer, cursor or lease-token data.
- Added application tests for healthy snapshots, multi-subsystem degradation, terminal failures, source outages, threshold validation and invalid sampling clocks.


### Projection rebuild heartbeat and fencing

- Added bounded, serialized lease renewal around both potentially long-running snapshot restoration and replay-batch execution.
- A failed/stalled renewal now stops the worker from recording progress, completing, or failing the rebuild under a stale lease token; the durable checkpoint remains the recovery authority.
- Exported the shared server-side lease heartbeat helper and added fake-timer regression coverage for long restore, long replay, and lease loss during replay.
- Projection callbacks must continue to enforce the lease fence inside their persistence transaction; heartbeats extend ownership but do not replace commit-time fencing.


### Supervised maintenance worker lifecycle

- Added a reusable application-level supervisor for outbox dispatch, invitation delivery and projection rebuild bounded workers.
- Serialize each process's batch execution; overlapping starts share one lifecycle rather than creating parallel loops.
- Poll after successful batches, apply capped exponential backoff after retryable failures, reset failure state after recovery, and halt on non-retryable errors.
- Implement cooperative graceful shutdown that wakes a pending delay, prevents another batch, and awaits active work without violating database/provider fencing.
- Expose a sanitized lifecycle snapshot and support explicit restart after stop or terminal failure.
- Added lifecycle tests for serial execution, shutdown during active work, retry backoff/reset, terminal halt/restart, thrown exception sanitization and timing validation.


### Invitation delivery claimed-batch recovery

The invitation delivery repository now supports token-fenced release of claimed work that was never started. The dispatcher releases only the unstarted tail of a batch after fatal processing errors, after all in-flight workers settle; released rows return to the ready queue without consuming an attempt. Unit and PostgreSQL integration coverage verifies the failure path and attempt accounting.


### Supervision coverage for expiry and retention

- Added worker-specific supervisors for the existing bounded Organization/Workspace invitation-expiry maintenance and event-history retention maintenance.
- Kept retention cutoff policy explicit at construction; repeated passes reuse the same cutoff and rely on the database watermark for safe continuation.
- Added application tests proving both supervisors invoke the intended bounded operation and stop without starting an extra batch.


### Coordinated maintenance worker lifecycle

- Added a process-local supervisor group to start and gracefully stop multiple named worker supervisors as one unit.
- Group shutdown requests every worker stop before awaiting completion, so one slow worker does not prevent other workers from receiving shutdown.
- Added restart, idempotent-start, shutdown and configuration-validation tests. Node signal registration and infrastructure teardown remain deployment-entrypoint responsibilities.


### API HTTP graceful shutdown

- Added idempotent SIGTERM/SIGINT handling for the Express HTTP listener.
- Stop accepting connections and close idle keep-alive sockets immediately while allowing active requests a bounded drain window.
- Force-close remaining sockets after a validated configurable deadline; surface shutdown errors through structured logs and a non-zero process exit code.
- Added lifecycle tests for draining, idempotency, timeout force-close, invalid configuration and close errors.
- Database/provider disposal remains outstanding because the current default API composition does not expose owned resource handles.


### Explicit PostgreSQL pool ownership

- Added `createPostgresPersistenceRuntime`, pairing the provider-neutral persistence port with an idempotent disposer for its postgres.js pool.
- Added `createDefaultApiApplicationRuntime`, returning the application facade and pool disposer; construction failures close the pool before propagating.
- Wired API SIGTERM/SIGINT shutdown to close the pool only after HTTP draining completes.
- Added tests for successful operations, exactly-once close and stable close-failure propagation.


### API readiness and maintenance lifecycle hardening

- Added `/livez` and `/readyz` probes; readiness flips to HTTP 503 immediately when graceful shutdown begins.
- Hardened worker-group startup to roll back partially started workers and preserve failure visibility.
- Worker-group shutdown now attempts all started workers, waits for their lifecycle completion, and aggregates failures.
- Added integration coverage for HTTP readiness transitions and failure-path coverage for worker startup/shutdown.


### API composition startup failure correction

- The default API runtime now awaits asynchronous domain-module registration before returning the application facade. Previously, the un-awaited Promise was mounted as if it were an ApiApplication, causing the production API declaration build to fail and allowing composition rejection to escape the resource-cleanup path.
- Failed asynchronous registration now enters the existing cleanup path and closes the PostgreSQL pool before startup rejects.
- Added regression tests for delayed registration, rejection cleanup and the application-only compatibility factory.


### PostgreSQL verification of Organization directory filters

- Added a real PostgreSQL application integration test for verified versus unverified email matching, display-name search, role-filtered invitations, ordinary-Member privacy and three-page filtered keyset traversal.
- Corrected the invalid-filter unit assertion to account for the required persisted-role authorization lookup on each request while proving that no directory/profile/invitation query runs for invalid filters.


### Organization HTTP identifier validation

- Added Express route-parameter validation for Organization, member and invitation UUIDs before application/database access.
- Added transport tests proving malformed Organization/member identifiers return stable 400 responses without invoking domain operations; updated route fixtures to use valid UUIDs.


### Transactional Organization directory authorization and full-length search

- Moved Organization, member, profile and pending-invitation directory reads into one PostgreSQL transaction.
- Hold the Organization parent row with `FOR KEY SHARE` and the caller's persisted membership with `FOR SHARE` through completion of the page read; this serializes deletion and role revocation against sensitive email/invitation visibility.
- Revalidate that the persisted role still matches the authenticated access resolution and fail closed on a concurrent role change.
- Expanded member search from 100 to 320 characters so verified-email search supports the full provider email bound; ordinary Members' SQL continues to omit email references.
- Added application-level lock-order assertions, PostgreSQL-backed directory coverage, and HTTP coverage for a full-length search term.


### Maintenance process resource ownership

- Added a process-level lifecycle runtime that coordinates named maintenance supervisors with shared infrastructure disposal.
- Shutdown requests all workers to stop and awaits their lifecycle promises before closing shared resources; disposal is attempted even if worker shutdown reports errors.
- Aggregates actual worker-stop and infrastructure-disposal failures. A worker lifecycle that ended in a terminal failed state remains visible in health snapshots but does not make otherwise successful cleanup fail; teardown-hook errors still reject.
- Exposes a sanitized status snapshot, makes concurrent shutdown idempotent, and prevents restart after disposal.
- Added tests for coordinated startup, shutdown ordering, multiple failure preservation, idempotency, pre-start disposal and terminal worker state.
- Deployment entrypoints still own signal registration, provider configuration and executable exit policy; no credentials or transports are fabricated.


### Maintenance startup rollback propagation

- Changed worker-group startup to rethrow synchronous worker startup exceptions after initiating rollback of previously started workers.
- The process runtime now joins that rollback and disposes shared resources when startup fails, while preserving the failure for the caller and lifecycle snapshot.
- Added regression coverage for partial-start rollback, startup error propagation and resource disposal ordering.


### Organization invitation expiry lock-order hardening

- Changed bounded invitation expiry to discover due tenant IDs without child-row locks, then acquire Organization parent locks in deterministic ID order before locking invitation rows.
- Preserve oldest-expiry-first selection, `FOR UPDATE SKIP LOCKED` concurrency, database-clock expiry checks, transactional delivery cancellation, and atomic audit writes.
- Serialize expiry against Organization deletion so deletion cannot hold the parent while expiry holds an invitation and waits on dependent delivery cleanup; when deletion wins, expiry rechecks the surviving parent set and safely skips removed invitations.
- Added repository SQL-order assertions and a PostgreSQL integration race that holds the Organization deletion lock while expiry waits, then verifies the deleted invitation is not processed.


## Phase 7 — Tenant lifecycle concurrency

### TEN-004 — Align Workspace lifecycle lock ordering

- Status: **Implemented; CI verification pending**. Workspace invitation issuance, acceptance, revocation, expiry, and membership mutations now acquire Organization and Workspace parent locks before invitation or membership rows. Expiry discovers bounded candidates without child locks and acquires all parent locks in deterministic ID order before its SKIP LOCKED claim. Add/retain PostgreSQL concurrency coverage for Organization deletion racing Workspace invitation expiry; continue auditing other tenant-scoped mutation paths for the same lock hierarchy.
- Acceptance: Workspace lifecycle mutations follow Organization → Workspace → child-row ordering; deletion races complete without deadlock or stale child mutation; membership and invitation audit/delivery writes remain transactionally atomic.


### TEN-005 — Serialize Organization membership cascades with Workspace lifecycle writes

- Status: **Implemented; CI verification pending**. Organization membership removal now takes an exclusive Organization parent lock before actor validation and target deletion. Because deleting an Organization membership cascades to Workspace memberships, this excludes Workspace invitation acceptance and membership mutations that follow the Organization → Workspace → child-row lock hierarchy. Organization role changes retain their shared parent lock; ownership transfer remains exclusive.
- Acceptance: membership cascade cannot acquire Workspace child locks while another tenant-scoped transaction holds a Workspace parent and waits on Organization membership; audit append remains in the same transaction.


### TEN-006 — Preserve invitation attribution independently of membership

- Status: **Implemented; CI verification pending**. Organization and Workspace invitation inviter foreign keys now reference `auth.users` rather than the mutable Organization-membership row. This allows membership removal and its Workspace-membership cascade without deleting or blocking on historical invitation records. The user FK remains restrictive, preserving referential attribution until invitation history is removed with its tenant.
- Acceptance: PostgreSQL integration coverage verifies both Organization and Workspace invitations remain attributed after the inviter's Organization membership is removed, while Workspace memberships still cascade. Migration 0018 updates Drizzle schema, journal, and snapshot.


### TEN-007 — Revalidate Workspace invitation actors inside the transaction

- Status: **Implemented; CI verification pending**. Workspace invitation creation and revocation now lock Organization/Workspace parents, then re-read the actor's persisted Organization and Workspace roles under row-share locks before changing invitations or delivery intents. Organization Owners/Admins can issue/revoke all roles; Workspace Admins can issue/revoke non-Admin invitations only. Removed or stale actors fail closed. Unit and PostgreSQL integration coverage verify denied issuance and revocation after membership removal.


### TEN-008 — Revalidate Workspace membership mutation actors

- Status: **Implemented; CI verification pending**. Workspace membership role changes and removals now re-read persisted Organization and Workspace actor roles under share locks inside the Organization/Workspace parent-locked transaction. Persisted role ceilings are intersected with the service-provided allowed roles; Organization Owners/Admins retain full Workspace administration, while Workspace Admins remain limited to Editor/Viewer targets. Stale or downgraded actors fail closed before target writes and audit events. Workspace mutations acquire an exclusive Workspace parent lock immediately after the Organization lock, eliminating the shared-to-exclusive lock upgrade cycle and serializing last-Admin checks. Repository tests cover stale-actor denial and Workspace Admin role ceilings; PostgreSQL integration coverage races two concurrent Admin demotions and verifies the last-Admin invariant and single audit event.


### TEN-009 — Enforce the Organization Owner invariant in PostgreSQL

- Status: **Implemented; CI verification pending**. Added deferred PostgreSQL constraint triggers on Organization insertion and membership writes. Every surviving Organization must have exactly one Owner at transaction commit: the partial unique index enforces at most one, while the triggers enforce at least one, including direct SQL inserts and membership moves/demotions/deletions. Deferral preserves atomic Organization creation with its initial Owner, ownership transfer, and cascading Organization deletion.
- Added PostgreSQL integration coverage proving Owner-less Organization creation, direct Owner demotion and deletion fail at commit and roll back; membership moves cannot orphan the source Organization, while existing transfer flows continue to preserve one Owner.


### Batched invitation delivery cancellation

- Status: **Implemented; CI verification pending**. The PostgreSQL delivery-intent adapter exposes transaction-bound `cancelMany` for up to 500 canonical UUID resource IDs, deduplicates repeated IDs, scopes every update by resource type, and atomically clears ciphertext plus lease ownership. `cancelForTenant` handles Organization deletion in one tenant-scoped statement without loading invitation IDs into application memory.
- Organization and Workspace expiry batches use `cancelMany` inside the same transaction as invitation state changes and audit events. Individual acceptance, revocation, and replacement retain single-resource cancellation; custom repositories remain compatible through optional bulk operations and per-resource fallbacks.
- PostgreSQL integration coverage verifies bounded batch cancellation, duplicate-ID idempotency, rejection of oversized/malformed batches, resource-type/tenant isolation, ciphertext erasure, stale-lease invalidation, and rollback of cancellation/ciphertext erasure when the parent invitation transaction aborts.


### TEN-010 — Preserve Workspace administrator continuity during Organization removal

- Status: **Implemented; CI verification pending**. Organization membership removal checks every Workspace where the target is an explicit Admin and refuses the cascade if any such Workspace has no other Admin. The Organization parent lock serializes the check against Workspace membership mutations; affected Workspace rows are locked in deterministic order before deletion.
- The failure is explicit (`ORGANIZATION_MEMBER_IS_LAST_WORKSPACE_ADMIN`) and directs operators to promote a replacement Workspace Admin first.
- Unit and PostgreSQL integration coverage verify that a sole Workspace Admin cannot be removed through Organization membership deletion, that promoting a replacement permits removal, and that only the successful removal is audited.


### Organization discovery keyset pagination

- Added an additive paginated Organization discovery operation and `GET /api/v1/organizations/page` endpoint while preserving the existing list contract.
- Queries only the authenticated actor's persisted Organization memberships, orders by immutable Organization UUID, validates an opaque UUID cursor, caps pages at 100, and uses one-row lookahead to emit a next cursor only when another page exists.
- Added literal, case-insensitive Organization-name substring filtering; SQL wildcard characters in search text remain literal.
- Added HTTP validation and application-composition coverage for search forwarding, literal matching semantics, and rejection before authentication/persistence for blank input. CI verification is pending.
- Status: **Implemented; CI verification pending**.

### TEN-011 — Verify Organization removal versus Workspace Admin promotion

- Added an application-level PostgreSQL integration race using the real Organization and Workspace membership repositories. A concurrent Workspace mutation holds the Organization key-share lock while a removal attempts to take the exclusive Organization lock; the test verifies promotion completes first, removal then observes the replacement Admin, and both audit events commit exactly once.
- The inverse lock-winner case is now covered: removal obtains the exclusive Organization lock first, rejects the final-Admin cascade without deleting the Organization membership or writing a removal event, then releases the lock so the queued replacement promotion can complete. The resulting Workspace retains both the departing Admin and replacement Admin.
- Both lock-winner orders are tested against the real repositories and PostgreSQL lock manager, including exactly-once audit assertions.
- Keep teardown dependency ordered (Workspace before Organization) and await in-flight repository operations before fixture cleanup.
- Status: **Both race outcomes implemented; CI verification pending**.

### Organization HTTP-to-PostgreSQL tenant boundary

- Added the integration at the API package boundary, keeping Express and route dependencies out of `modules/application`.
- Mounts the production Organization router over the real composed application and PostgreSQL adapter; exercises own-tenant directory reads and membership-scoped discovery.
- Verifies cross-tenant HTTP denial for directory reads, metadata updates, invitation issuance, member role changes/removal, ownership transfer and deletion, plus missing-bearer rejection; re-reads persisted state to prove denied mutations are inert.
- Adds a successful HTTP-to-PostgreSQL lifecycle: create, optimistic metadata update, invitation issue/revoke, member promotion, ownership transfer, former-owner removal and tenant deletion. The test asserts each persisted transition and restores authentication identity after transfer.
- Ownership transfer now validates the target user identifier as a UUID at the HTTP boundary, consistent with the persisted UUID schema; malformed targets fail before application/database access.
- The integration is conditional on `DATABASE_URL`; CI executes it with the PostgreSQL service enabled.
- Status: **Implemented; latest CI passed for the preceding tenant-isolation slice; expanded lifecycle coverage pending CI**.


### Exact PostgreSQL timestamps for Organization optimistic concurrency

- Preserve PostgreSQL's full microsecond timestamp precision in Organization create and metadata-update API responses. JavaScript Date serialization truncates PostgreSQL microseconds to milliseconds; feeding that truncated token back into an exact timestamp compare caused every subsequent metadata update to return a false conflict.
- Return a canonical UTC timestamp string directly from PostgreSQL for both create and update, and use that exact value for audit occurrence timestamps and optimistic-concurrency tokens.
- Extend the HTTP-to-PostgreSQL lifecycle integration to assert six-digit fractional precision, reject a stale update with the stable conflict response, and verify the rejected write leaves the latest Organization name unchanged.


### Organization timestamp precision regression follow-up

- Align application-composition persistence fixtures with PostgreSQL's text-formatted microsecond timestamps for Organization create and metadata update.
- In the real HTTP/PostgreSQL lifecycle, compare the exact creation response token to the persisted timestamp before issuing the optimistic update. This distinguishes database token mismatch from route/application handling and keeps stale-token rejection as a separate assertion.
- Correct the six-digit timestamp regex to assert digit classes rather than literal backslash characters.
- CI on commit 8d50da1 confirmed the fixture and regex corrections; the authorized metadata PATCH still returns 409. The database equality assertion was initially placed after the PATCH and therefore could not diagnose the precondition. It now runs immediately after creation, before the first update, and also verifies the create response carries six fractional digits.

### Organization optimistic-concurrency lock refinement

- Evaluate the expected token by comparing the canonical UTC microsecond string produced by PostgreSQL with the exact request string while holding the Organization row lock, then update that locked row by primary key. The token comparison now uses the same representation used by create, directory reads, and metadata-update responses; it avoids a timestamp-cast equality path that failed despite identical formatted values.
- In the HTTP lifecycle, obtain the current version token from the persisted directory after seeding the additional member, and verify canonical timestamp text equality against PostgreSQL. The subsequent stale-token attempt reuses the exact pre-update token and must leave persisted metadata unchanged.
- Status: implementation committed; awaiting CI verification.

### Organization canonical version tokens across read surfaces

- Normalize Organization timestamps returned by the membership list, paginated list, and transactional detail/directory read to the same UTC microsecond string used by create and metadata update. PostgreSQL's default timestamptz text representation is session-dependent (for example, a space separator and +00 offset) and cannot be reused as the optimistic-concurrency token.
- Keep the row lock as the compare-and-write serialization point, but revalidate the actor's persisted role before returning a stale-token conflict so unauthorized callers do not receive concurrency-state information.
- Update composition tests to model the explicit canonical-token match result and assert the two-parameter update query. CI previously found three failures: directory timestamp representation, the success fixture's missing match result, and authorization precedence. These changes address those concrete causes; CI verification remains outstanding.


- CI correction on `dade14c`: the Organization HTTP lifecycle test read `data.id` from the invitation receipt, while the public receipt contract correctly exposes `data.invitationId`. Updated the PostgreSQL-backed HTTP test to assert the complete receipt shape and use the contract field for revocation. The initial run had 969 passing tests and this single stale assertion failure; rerun required.


- Organization membership audit events now inherit the request correlation ID supplied at the API boundary. Role changes, removals, and ownership transfers pass the ID through application composition and the membership service into the transactional PostgreSQL outbox; repository adapters no longer mint unrelated correlation IDs for these mutations. Repository event assertions verify the persisted correlation ID. CI verification is pending.


- Organization membership audit correlation now propagates the authenticated request correlation ID through role changes, removals, and ownership transfers. PostgreSQL integration callers and assertions cover the correlation ID on persisted event envelopes. CI run #51982682905 exposed stale direct-repository integration callers missing the newly required correlation ID and a lifecycle test querying a nonexistent invitation `id` field; both test defects are corrected, with CI re-verification pending.


- Organization invitation request correlation is now propagated from authenticated API context through issuance/replacement, verified acceptance, and revocation service contracts into PostgreSQL audit/outbox events. Scheduled batch expiry remains independently correlated as a system operation. Repository and service tests now supply explicit request IDs and assert audit event envelopes preserve them; CI verification is pending.

- Fixed PostgreSQL invitation lifecycle integration fixtures to pass request correlation IDs through direct repository calls, and assert persisted event-log correlation for acceptance and revocation. CI had passed build, type-check, lint, and migrations; the PostgreSQL suite exposed missing correlation IDs in direct test setup. Corrected pending rerun.

## Workspace invitation audit correlation

- Request correlation is propagated from authenticated application context through the invitation service and PostgreSQL repository for issuance/replacement, acceptance (including membership creation), and revocation. Batch expiry intentionally retains a system-generated correlation ID.
- Application-composition tests verify request IDs reach repository SQL/outbox work; repository contract tests verify event envelopes; PostgreSQL tenant-isolation integration tests now assert persisted IDs for replacement, successful revocation, and acceptance's membership plus invitation events.
- CI verification pending.


## Workspace membership audit correlation

- Authenticated request correlation IDs now flow through Workspace membership role changes and removals from API composition, through the membership service and repository contracts, into the transactional PostgreSQL audit event envelopes.
- Repository-generated event IDs remain independent UUIDs; user-initiated audit correlation no longer uses an unrelated repository-generated UUID.
- Service and repository fixtures supply explicit correlation IDs, application-composition tests verify the authenticated ID reaches event persistence, and PostgreSQL tenant-isolation integration coverage asserts both persisted role-change and removal audit rows retain the request ID.
- Existing Organization/Workspace lock ordering, persisted actor-role revalidation, target-role compare-and-set, final-Admin protection, and atomic outbox writes are unchanged.
- Status: implementation committed; CI verification pending.


### Project mutation audit trail

- Project creation, metadata updates, and lifecycle transitions append versioned domain events to the durable event log and delivery outbox in the same PostgreSQL transaction as each project mutation.
- Events preserve the authenticated request correlation ID and actor/project/workspace identity. Metadata events record changed field names rather than potentially sensitive project metadata values.
- An outbox failure aborts the surrounding transaction so project mutations cannot commit without their audit records. Project command tests cover all three event contracts, request correlation, and audit-enqueue rollback.
- Status: implementation committed; CI verification pending.


### Project optimistic-concurrency token normalization

- Project create, metadata update, and lifecycle transition now return and compare one canonical UTC timestamp token with PostgreSQL microsecond precision.
- Metadata and lifecycle writes compare the token against the locked row before mutation, then update by primary key and Workspace while retaining the row lock as the serialization point. This avoids session-dependent timestamp text/cast equality failures and preserves stale-write rejection.
- PostgreSQL integration coverage verifies a stale metadata token is rejected without persisting a project audit event before the valid update proceeds.
- Status: implementation committed; CI verification pending.




### Project tenant-parent lock ordering

- Project create, metadata update, and lifecycle transitions now acquire tenant locks in deterministic Organization → Workspace → Project → membership order. Update/transition first resolve the Project's Workspace scope without a row lock, then lock the Organization and Workspace parents in separate statements before taking the Project row lock and revalidating actor membership.
- Separate parent-lock statements are intentional: a joined `FOR SHARE` query does not guarantee PostgreSQL will acquire relation locks in the desired tenant hierarchy order. Parent locks serialize Project writes against Organization deletion and Workspace lifecycle/membership mutations before child locks are taken.
- Added command-adapter coverage asserting the exact lock sequence for metadata writes and create authorization coverage for parent locks. PostgreSQL integration now holds the Organization parent lock, verifies the Project mutation blocks there, and proves the Project row remains independently lockable until the parent lock is released. The separate membership-revocation race continues to verify stale actors cannot write or emit audit events.
- Status: implementation, unit coverage, and PostgreSQL race coverage committed; CI verification pending.

### Project mutation versus membership-revocation serialization

- Added a PostgreSQL integration race using the real Project command adapter and PostgreSQL lock manager. A transaction holds the actor's Workspace membership row, a Project metadata mutation queues on the adapter's `FOR SHARE` authorization check, and the holder deletes both Workspace and Organization membership before committing.
- The test waits for PostgreSQL to report the command blocked by the membership lock before releasing it, eliminating scheduler-dependent race assertions.
- Acceptance: the queued Project mutation must re-evaluate persisted membership after the revocation commits, return the non-disclosing `PROJECT_NOT_FOUND_OR_FORBIDDEN` result, leave Project metadata unchanged, and emit no audit event.
- Status: integration coverage committed; CI verification pending.

### Project access-token and read/write authorization consistency

- Project list and detail queries now return the same canonical UTC timestamp token (including PostgreSQL microseconds) as Project mutation commands. A token read through the access port can be supplied directly to an optimistic-concurrency update without depending on the database session time zone.
- PostgreSQL integration coverage now exercises the read-to-update token round trip and verifies Workspace viewer permissions: viewers can read, but cannot update metadata or archive Projects.
- Status: implementation and regression coverage committed; CI verification pending.

### Project lifecycle parent-lock fail-closed correction

- Lifecycle transitions now stop with the non-disclosing Project-not-found/forbidden result when Organization or Workspace parent validation/locking fails; they no longer proceed to lock the Project row or authorize membership against an unprotected tenant scope.
- Unit coverage asserts the lifecycle lock sequence (Organization → Workspace → Project → membership) and verifies a missing Organization prevents Project row locks, writes, and audit events.
- PostgreSQL integration coverage races a lifecycle transition against an exclusive Organization lock, verifies the transition waits on the parent before the Project row is locked, then verifies the transition and exactly one correlated audit event after release.
- Status: implementation and regression coverage committed; CI verification pending.


### Project lifecycle versus Workspace role downgrade

- Added a real PostgreSQL integration race using the production Project command adapter and the same Organization key-share → Workspace exclusive parent-lock order used by Workspace membership mutations. The competing transaction downgrades the acting Workspace Admin while retaining both parent locks through commit.
- The test waits for PostgreSQL to confirm the lifecycle command is blocked on the Workspace parent before allowing the downgrade to commit. The transition must then re-read persisted membership, reject the now-Editor actor, preserve the Project's draft state, and emit no lifecycle audit event.
- This complements parent-lock ordering and membership-revocation coverage by proving authorization remains current across the complete lifecycle transition path without introducing a sibling-domain import into Project tests.
- Hardened the race harness so the held tenant locks are always released after observation/assertion failures, SQL setup failures unblock the synchronization barrier, and the downgrade must affect exactly one persisted membership row. This prevents a failed regression from hanging the PostgreSQL integration teardown.
- Status: implementation and integration coverage committed; CI verification pending.


### Bounded invitation-delivery ciphertext key rotation

- Added an explicitly invoked application maintenance operation that rewraps pending Organization and Workspace invitation payloads using the active key supplied by the existing SecretEncryptionPort. The authenticated context is reconstructed from persisted tenant, invitation resource type/ID, purpose and exact expiry timestamp; plaintext is never persisted or returned.
- Work is bounded to 100 rows per transaction and uses FOR UPDATE SKIP LOCKED, allowing multiple maintenance workers to divide the queue without blocking delivery claims. Leased intents are excluded because a worker may already hold their previous envelope in memory; historical keys must remain available until those leases complete or expire.
- Rewraps are staged before any writes so malformed rows or cryptographic failures abort the batch without partial ciphertext updates. Already-current rows only advance their scan timestamp; ordering by updated_at prevents them from permanently starving older-key ciphertext in later batches.
- Added unit coverage for Organization and Workspace context binding, bounded SQL locking, active-key no-op behavior, scan progress, malformed persisted envelopes, cryptographic failure atomicity and invalid limits.
- Deployment scheduling, managed KMS/HSM implementation, key-retirement policy and PostgreSQL end-to-end verification remain outstanding. Historical keys must not be retired until no unexpired pending or leased ciphertext references them.
- Status: implementation and unit coverage committed; CI verification pending.

### Invitation-delivery key-rotation PostgreSQL verification

- Added application-layer PostgreSQL integration coverage against the real invitation-delivery table: Organization and Workspace rows are rewrapped with their exact persisted authentication context; leased and expired rows remain untouched; and a cryptographic failure after an earlier successful rewrap leaves every ciphertext unchanged through transaction rollback.
- The first CI execution completed build, type-check, lint and migrations successfully but failed during the full test suite. One failure was a non-spy assertion in the new unit test and has been corrected. The same run also exposed failures in existing Project and core invitation-delivery integration tests; those remain to be isolated from this rotation change during the current CI run.
- Status: PostgreSQL integration coverage committed; full-suite verification pending.



### Invitation-delivery key-rotation operations

- Added a worker-supervisor factory for bounded invitation ciphertext rotation. It reuses the process maintenance supervisor's serial execution, retry backoff, terminal-error handling and graceful stop behavior; deployment composition can now run rotation alongside existing maintenance workers without introducing an independent timer loop.
- Added an aggregate PostgreSQL health reader parameterized by the configured active key ID. It reports pending unexpired ciphertext count eligible for rotation, leased historical ciphertext that is deliberately not rotated while a worker may hold an envelope in memory, distinct historical-key count across both states, and oldest pending rotation age. SQL returns no key IDs, tenant identifiers, ciphertext or plaintext; the leased count prevents operators from treating a drained pending queue as proof that an old key can be retired.
- Added supervisor lifecycle and health-reader tests for SQL eligibility, aggregate parsing, invalid configuration, normalized persistence failures and no-op empty batches. Added PostgreSQL integration coverage proving the health query excludes expired and active-key rows while counting historical-key pending ciphertext.
- Deployment must still register the supervisor in the maintenance process worker group, supply the actual active key ID from deployment encryption configuration, and schedule the maintenance process. Historical-key retirement remains blocked until pending and leased ciphertext no longer depend on a key.
- Status: implementation and unit coverage committed; CI verification pending.


- Integrated invitation-delivery key-rotation health into the consolidated operational-health reader as an optional subsystem. When configured, the snapshot now includes pending rotation backlog, leased historical ciphertext, historical key count and oldest pending age.
- Added configurable warning thresholds for pending rotation backlog and leased historical-key references. A nonzero leased historical count is visible as a warning by default; this is intentionally not treated as rotatable work because in-flight dispatchers may hold the old envelope.
- Consolidated health fails closed if the configured rotation-health source is unavailable, and it omits the optional snapshot field when rotation health is not configured to preserve existing consumers.
- Added regression coverage for backlog/leased-key signals, threshold validation and normalized health-source failures.
- Remaining: wire the reader into the deployment's actual health endpoint/maintenance composition with the configured active key ID; this repository currently exposes the composition primitive but no dedicated API operational-health route was found in the inspected route set.

- Added a rotation-age warning using the existing pending-age threshold, alongside count-based backlog and leased-key signals. Count thresholds explicitly accept zero so any leased historical ciphertext can trigger a warning; duration thresholds remain strictly positive.

- Added `createPostgresOperationalHealthReaderForApplication` to compose the outbox, invitation delivery, projection rebuild and key-rotation aggregate readers from one PostgreSQL persistence adapter and the configured active encryption key ID. This is the application-level wiring primitive needed by a trusted health endpoint without duplicating adapter construction.
- Added a composition regression test verifying all four PostgreSQL health queries contribute to one healthy snapshot.


- Added an authenticated API operations endpoint at `GET /internal/ops/health`. It composes the existing aggregate PostgreSQL health reader from the API runtime's owned persistence adapter and the configured active encryption key ID.
- The endpoint requires a dedicated `OPERATIONAL_HEALTH_TOKEN` bearer credential (minimum 32 characters), uses constant-time digest comparison, sends no-store headers, and normalizes health-reader failures without exposing database errors. It is mounted only when both `OPERATIONAL_HEALTH_TOKEN` and `SECRET_ENCRYPTION_ACTIVE_KEY_ID` are configured; partial configuration disables the endpoint and emits a bounded warning.
- The API runtime now exposes its existing owned persistence adapter alongside the application and disposer; the API process still owns and closes that pool through its existing graceful-shutdown path.
- Added HTTP route coverage for missing/invalid credentials, successful authenticated aggregate response, normalized persistence failure, cache prevention and weak-secret rejection.
- Remaining: wire a real managed encryption key provider into invitation creation and the delivery worker, then source `SECRET_ENCRYPTION_ACTIVE_KEY_ID` from that same provider configuration rather than setting it independently. This endpoint currently monitors rotation state; it does not itself configure encryption or run the rotation worker.

- Applied an IP-based 30-requests-per-minute limiter to the internal operations router in addition to the high-entropy bearer credential check, with standard rate-limit headers and a normalized 429 response.


- Added `createPostgresInvitationDeliveryMaintenanceRuntime` as an application-level process composition. It constructs the PostgreSQL invitation dispatcher, supervises delivery and bounded ciphertext rotation as independent serial workers, and owns one shared shutdown/disposal boundary.
- Delivery and key rotation now have explicit, separate polling/retry policies; defaults are 1 second for delivery and 60 seconds for rotation, with delivery batch, dispatcher, rotation batch and worker policies injectable by deployment composition.
- Shutdown joins both workers before invoking the caller-owned resource disposer. The composition deliberately does not create its own persistence pool or encryption provider; the process entrypoint must pass the same provider used by invitation creation and the same persistence runtime.
- Added composition tests for dependency wiring, independent worker lifecycle, shared resource disposal ordering, safe defaults and fail-fast disposer validation.
- Remaining deployment integration: there is no dedicated maintenance executable in the repository tree yet. A deployment process still needs to instantiate this runtime with its actual transport and managed encryption provider, call `start()`, and call `stop()` from process signals. Do not start it inside the API process unless a deliberate single-process deployment is selected; running workers in every API replica would multiply delivery and rotation polling.


- Added `createEnvironmentSecretEncryptionKeyProvider` to the server-only core adapter surface. It parses a secret-manager-injected JSON keyring, validates canonical unpadded base64url 256-bit material and key identifiers, requires the active key to be present, serves active and historical key copies, and zeroizes provider-owned buffers on idempotent close.
- Added an end-to-end adapter test proving ciphertext written under an old key remains decryptable when that key is retained as historical, and can be rewrapped under the new active key without changing the authenticated invitation context.
- Documented the keyring format and its security boundary in `modules/core/README.md`. This is a practical secret-manager environment-injection provider, not a remote KMS/HSM implementation; remote custody, permissions, automated key distribution and retirement remain outstanding.

### Maintenance composition exact-optional build correction

- The first complete CI build after adding the invitation maintenance runtime exposed three TypeScript errors under `exactOptionalPropertyTypes`: the runtime passed explicit `undefined` for dispatcher options and rotation limits, and the PostgreSQL operational-health composition did the same for thresholds and clock.
- Corrected both composition boundaries to conditionally spread optional properties only when values are supplied. This preserves the public optional-property contracts rather than weakening them to accept explicit undefined.
- Commits: `6054c4d` and `d2c27a6`. CI re-verification is pending; the prior run stopped at the application package build, so typecheck, lint, migrations and tests did not execute in that run.

### Provider-neutral invitation HTTP gateway adapter

- Added a server-only `createHttpInvitationDeliveryTransport` implementing the invitation transport port. It sends recipient, invitation token, resource identity and expiry to a deployment-owned gateway over HTTPS, authenticates with a bearer credential, and forwards the durable intent ID as the idempotency key.
- Redirects are rejected to prevent credentials/tokens being forwarded to another origin. Remote plaintext HTTP, URL credentials, weak bearer credentials, invalid timeout settings and malformed delivery intents are rejected. Localhost HTTP is permitted for development integration.
- HTTP 408/425/429/5xx and network/timeout failures are retryable; other non-2xx statuses are terminal. Provider exception details are not exposed through application errors.
- Added adapter tests for payload/header contract, idempotency, retry classification, terminal classification, network error normalization, endpoint validation and malformed intents.
- This is a transport adapter, not an email vendor integration: deployment still needs an approved gateway that honors idempotency and does not log bearer tokens. CI verification pending.


## Invitation delivery deployment integration

- [x] Add an application composition root that creates the PostgreSQL persistence runtime, environment-injected encryption keyring, Node AES-256-GCM adapter and HTTP gateway transport as one owned maintenance runtime.
- [x] Add a dedicated API-package maintenance executable and root/Turbo build/start/dev tasks. The production task builds its package dependency graph before launch. It starts delivery and key-rotation supervisors outside API replicas, coordinates SIGTERM/SIGINT shutdown, monitors terminal worker failure, closes the database pool after workers stop and zeroizes provider-owned key material.
- [x] Add composition tests for dependency wiring, disposal order, keyring zeroization after database-close failure, invalid gateway configuration cleanup and aggregated startup/disposal errors.
- [x] Document required secret-manager values, separate-process deployment, gateway idempotency contract and the current active-key-ID configuration constraint.
- [ ] Run the new executable through CI build, type-check, lint and full test jobs; the first push run is not yet a verification result.
- [x] Fail closed in the maintenance process when the optional non-secret `SECRET_ENCRYPTION_ACTIVE_KEY_ID` supplied to API health reporting differs from the keyring's active ID. The API does not load key material; full configuration centralization remains a deployment/configuration follow-up.
- [ ] Select and deploy a real email gateway with idempotent acceptance, token-safe logging and provider-level delivery monitoring.
- [ ] Select a managed KMS/HSM provider, automate key rotation scheduling and establish a conservative historical-key retirement policy covering pending, leased and retryable delivery records.
- [ ] Add deployment-level smoke tests against a real PostgreSQL instance and approved gateway; no production credentials or gateway endpoint are available in repository context.


### CI test-suite failure analysis and corrections

- The maintenance executable's first full CI test run passed package build, strict type-check, lint and migrations, then exposed test failures in existing PostgreSQL integration fixtures and new maintenance coverage.
- Corrected key-rotation unit expectations to assert the persisted resource ID verbatim (the implementation correctly uses the exact ID in authenticated encryption context).
- Corrected the PostgreSQL rotation integration test to import the intent repository from its actual public `@repo/core/server` export rather than from the application maintenance module.
- Corrected the maintenance composition test to make the mocked HTTP transport reject invalid remote HTTP configuration, so the cleanup assertion exercises the failure path it claims to cover.
- Updated worker integration tests to claim a bounded full batch and select their own intent by ID; queue claims are global and tests must not assume their fixture is the first tenant selected while other PostgreSQL integration suites run concurrently.
- Normalized JSONB string/object representations in rollback assertions, fixed the Project creation statement index after the added parent-lock queries, and supplied the missing viewer ID in the Project PostgreSQL membership fixture.
- Relaxed the rate-limit header assertion to accept the standard policy header or Retry-After header emitted by the installed express-rate-limit version.
- Re-run the complete CI workflow after these corrections; the prior test run had 12 failures (10 failed tests and 2 failed suites). No new CI result is claimed yet.


### Invitation maintenance lifecycle expansion and key-retirement safety

- Added Organization and Workspace invitation-expiry maintenance as a third supervised worker in the dedicated PostgreSQL invitation maintenance process. Expiry now runs alongside delivery and ciphertext rotation, with its own bounded batch and retry/poll policy; all three workers are joined before shared database/key resources are disposed.
- Expanded the PostgreSQL rotation-health query to recognize both object-shaped JSONB envelopes and legacy JSONB string envelopes. Live pending/leased rows whose key ID cannot be decoded are now counted explicitly as unknown rather than silently omitted from the distinct historical-key count.
- Unknown live envelopes now raise a critical operational-health signal. This prevents a malformed or legacy-encoded row from being mistaken for evidence that every historical key is safe to retire.
- Corrected the latest CI failures: workspace invitation encryption context must retain the exact persisted resource ID; PostgreSQL JSONB values are normalized in integration assertions; aggregate health assertions no longer assume a globally shared integration database contains only one suite's fixtures; and the Project membership-race fixture now initializes the description it later asserts.
- Status: implementation and regression coverage committed; re-run full CI verification pending. Real gateway, managed KMS/HSM, deployment smoke tests and a formal historical-key retirement approval process remain outstanding.


### Historical-key retirement safety and keyring input bounds

- Corrected the rotation health semantics: unexpired pending intents remain eligible historical-key references, while every leased intent remains a reference regardless of invitation expiry. A leased dispatcher may still hold work after the invitation's expiry timestamp; expiry alone is not proof that its historical key can be retired.
- Expanded PostgreSQL integration coverage with an expired-but-still-leased row using a distinct historical key. The health query must continue reporting both the leased reference and its distinct key after invitation expiry.
- Bounded the environment-injected keyring parser to 16 KiB and 64 entries before decoding key material, preventing unbounded JSON parsing and excessive in-memory historical-key retention. Added boundary regression coverage and documented the limits.
- Status: code and integration coverage committed; full CI verification pending. These safeguards improve retirement visibility but do not replace a deployment-level lease-drain/grace procedure or explicit key-retirement approval.


### Key-rotation CI regression follow-up

- The latest full CI run passed workspace build, strict type-check, lint and database migrations, then reported two failures in the new key-rotation coverage (1,031 of 1,033 tests passed).
- Corrected the health-reader unit fixtures to include the newly required unknown-envelope aggregate column. Corrected the expired-but-still-leased PostgreSQL fixture to use a historical creation timestamp; its prior current creation timestamp violated the schema invariant that invitation expiry must be later than intent creation, so the intended leased row was never inserted.
- The integration assertion now exercises the intended state: an expired invitation can still have an active lease, and its historical key must remain represented in retirement health. Full CI re-run pending.


### Invitation key-retirement gate and CI follow-up

- Added a key-targeted PostgreSQL retirement assessment. It counts the target key across every retained invitation-delivery intent state (including delivered, failed, cancelled and expired rows), separately counts unknown envelopes in live pending/leased work, and returns only aggregate counts and stable blocker codes.
- Retirement additionally requires an explicit deployment attestation that every delivery consumer is drained and a valid drain timestamp; a configurable grace interval must elapse after that timestamp. Invalid timestamps/configuration, malformed aggregates and persistence errors fail closed. The assessment does not delete keys or claim global retirement safety: other ciphertext domains, external dispatchers, KMS/secret-manager replicas and backups require independent inventory.
- Added regression coverage for clean eligibility, retained references, unknown live envelopes, incomplete drain attestation, grace-period enforcement, invalid inputs and normalized database failures. Exported the assessment through the application maintenance facade and documented the operational contract.
- Latest CI run #2149 passed build, type-check, lint and migrations but failed one health-reader unit assertion because the expected snapshot omitted the newly added unknownEnvelopeCount field. Corrected the expected snapshot. Full CI verification of this change set is pending.


### PostgreSQL key-retirement assessment integration coverage

- Added a real PostgreSQL integration case for the key-targeted retirement assessment. It creates retained delivered, failed, cancelled and expired intents referencing a unique historical key, plus a live pending row with an unknown envelope, then asserts the production query counts all four retained references and blocks on unknown live work and missing consumer-drain attestation.
- The test also verifies that the returned assessment contains no key identifier. It runs in the existing DATABASE_URL-gated PostgreSQL application integration suite and shares its tenant-scoped cleanup.
- CI run #2155 had cleared repository boundary, dependency graph, generated-client and migration-history checks when this integration coverage was added; its final result is superseded by the new commit and must be re-run.


### Malformed ciphertext envelope retirement blocker

- Tightened the invitation-delivery retirement SQL: unknown live work now includes structurally malformed ciphertext envelopes, not only absent/blank key IDs. It validates object shape, format version, string key ID, algorithm, nonce, authentication tag and ciphertext; malformed JSONB string envelopes fail closed. A valid-looking key ID on an incomplete envelope can no longer make the unknown-envelope aggregate appear clear.
- Expanded unit SQL assertions and the PostgreSQL integration scenario to cover both a completely unknown envelope and a partially populated envelope with a key ID but missing required cryptographic fields. The test also verifies that all retained terminal-state references remain counted.
- CI verification remains pending; each direct push supersedes the previous CI run due to branch-level cancel-in-progress.


### AES-256-GCM envelope validation parity

- Extended unknown-live-envelope detection to match the current Node encryption adapter's supported envelope contract: exact AES-256-GCM algorithm identifier, version 1, non-empty key ID, 12-byte nonce base64url length, 16-byte authentication-tag base64url length and base64url ciphertext syntax. Empty ciphertext remains valid for empty plaintext.
- Added unit assertions for the SQL validation predicates and documented the envelope compatibility boundary. This closes the gap where a row could carry a non-empty key ID but unusable cryptographic metadata and therefore evade the unknown-envelope retirement blocker.
- Full CI verification of the consolidated change set is pending.


- Corrected the AES-GCM SQL shape predicates to use explicit length and forbidden-character checks for base64url fields; this avoids malformed SQL pattern literals while preserving valid empty ciphertext support. Added assertions for the nonce and authentication-tag length checks.


### Legacy ENCRYPTION_KEY storage inventory

- Repository tracing confirmed two database-backed consumers of the legacy `ENCRYPTION_KEY` AES-256-GCM helper: `secrets.content` (user vault; values beginning with `nrn_live_` are accepted without encryption) and `deployed_workflows.secret_key` (private workflow deployment credentials encrypted by `deploy.workflow.controller.ts`). These legacy `iv:tag:ciphertext` values contain no key ID and are a separate key domain from the versioned invitation-delivery keyring.
- Added `createPostgresLegacySecretEncryptionStorageInventory` to count both stores, classify legacy hex ciphertext, separately identify prefixed opaque vault credentials, and report unclassified values. Counts represent records, not distinct key references. The reader fails closed on malformed aggregates or database errors and always returns `globalRetirementApproved: false` with explicit `known_legacy_database_stores_only` coverage.
- Added unit coverage for classification, aggregate validation and error normalization, plus a DATABASE_URL-gated PostgreSQL integration test that executes the inventory against the actual migrated schema. Exported the reader and documented the key-domain and backup/replica limitations.
- Remaining work: build a safe legacy-secret migration/rewrap path with authenticated per-record contexts, preserve rollback and old-key retention, and extend deployment inventory to backups, replicas and externally exported copies before any global retirement decision.


### Legacy encryption operational-health integration

- Integrated the legacy database inventory into the consolidated PostgreSQL operational-health reader and the existing authenticated internal API health endpoint. The snapshot reports aggregate vault/deployment counts and a warning for remaining legacy ciphertext; unclassified values are critical. Opaque `nrn_live_` credentials remain a separate count and are not incorrectly treated as ciphertext.
- Added unit coverage for warning/critical signal behavior, fail-closed inventory-source errors, and the five-reader PostgreSQL composition. The API continues to expose aggregate-only health data; no secret values, user IDs or key identifiers are returned.
- This remains limited to the known database tables and is not evidence that external copies, backups, replicas, WAL, exports or runtime caches are clear. A bounded, resumable legacy rewrap implementation and deployment-wide copy inventory remain required before retirement can be considered.


### Permanent credential context and envelope persistence primitives

- Extended the versioned secret-encryption context to support an explicit authenticated `expiresAt: null` for records with no established expiry. The Node AES-256-GCM adapter allows these permanent contexts without consulting a synthetic expiry or depending on the host clock; timestamped contexts retain strict expiry checks.
- Added stable purpose/tenant/resource context factories for user vault rows (`vault-secret`) and deployed workflow rows (`workflow-deployment-secret`). Both bind the owner `user_id` as tenant and the immutable row ID as resource identity; they reject empty or padded identifiers.
- Added strict v1 envelope serialization/parsing at the core persistence boundary, including exact field-set validation, algorithm/version/key-ID checks, canonical unpadded base64url shape checks and a 1 MiB serialized-value bound. Added contract, adapter and context tests, including permanent credential encrypt/decrypt/rewrap.
- These are migration prerequisites, not a completed migration: legacy readers still use the legacy `ENCRYPTION_KEY` helper. Do not write v1 envelopes into production vault/deployment columns until read paths are upgraded to recognize and decrypt them. Next: implement dual-format readers with an explicitly composed versioned encryption port, then bounded `FOR UPDATE SKIP LOCKED` migration and row-level verification.


### Legacy decrypt compatibility adapter

- Added `createNodeLegacySecretDecryptor`, a read-only AES-256-GCM adapter with injected historical key custody. It validates the exact 12-byte IV / 16-byte authentication tag / even-length hex ciphertext format, supports empty plaintext ciphertexts, returns normalized key/decryption errors, and zeroizes its working key copy. It does not read process environment, log secrets, or expose a legacy encrypt operation.
- Added cryptographic regression tests for valid ciphertext, empty plaintext, malformed/truncated/tampered ciphertext, provider failure and invalid key size. Corrected the SQL inventory classifier to count valid empty legacy ciphertexts instead of incorrectly marking them unclassified.
- Added an API-owned dual-format reader and wired it into both runtime vault resolution and private deployed-workflow authentication. The reader parses strict v1 envelopes first and binds decryption to the stable user/row context; historical IV:tag:hex values use only the read-only compatibility adapter. JSON-shaped malformed/unsupported envelopes fail closed and cannot downgrade to legacy parsing. The API composes the versioned provider from SECRET_ENCRYPTION_KEYRING_JSON and the historical provider from ENCRYPTION_KEY, then zeroizes the provider-owned legacy key copy and closes the versioned keyring during graceful shutdown.
- Added dual-format reader tests for v1 context binding, legacy fallback, malformed-envelope downgrade prevention and missing versioned-provider behavior. Added vault service decoder injection while preserving existing default legacy behavior for non-API consumers.
- Added a bounded transactional rewrapper for both tables. It selects legacy rows using FOR UPDATE SKIP LOCKED, binds each v1 envelope to the owner and immutable row ID, uses compare-and-set updates, and commits both stores atomically per batch. A failed decrypt/encrypt/query rolls back the batch; already migrated rows are excluded on rerun. Batch size is constrained to 1–500 and the service returns aggregate-only progress. The completion gate also counts unclassified values and does not report completion while unknown credential formats remain; known nrn_live_ vault credentials are classified separately.
- Added a dedicated start:secret-rewrap executable. It requires the historical key and versioned keyring, loops through batches until no legacy ciphertext remains, stops on no progress, emits only aggregate counters and closes database/keyring resources. Opaque nrn_live_ values are excluded unless explicitly opted in.
- Extended the operational inventory to distinguish supported v1 envelope rows from legacy ciphertext and unclassified values, preventing migrated v1 rows from being reported as unknown. The inventory recognises the serializer's canonical JSON property order; runtime parsing remains stricter.
- Added rewrapper tests for both-store migration, tenant/row context binding, bounded locking, transaction rollback, and batch-size validation. Updated encryption provider contracts and adapter behavior to zeroize caller-owned key copies after encrypt/decrypt.
- Before running against production, verify the configured historical key matches all legacy rows, validate the v1 keyring retention policy, take a recoverable database backup, and test the command against a production-like snapshot. External copies/backups/WAL/replicas still require independent inventory.

- [x] Add a dual-format credential runtime reader for vault and deployed-workflow secrets. It authenticates v1 envelopes with stable tenant/row contexts, retains strict read-only legacy AES-GCM compatibility, fails closed for malformed JSON-shaped envelopes, and preserves `nrn_live_` opaque vault credentials without decrypting them.
- [x] Route API credential-crypto dependencies through the application API facade; CI boundary check identified and drove removal of direct API imports from `@repo/core/server`.
- [ ] Before enabling any production rewrap, verify the process-level reader is composed in every API replica and all non-API consumers that read these two stores use the same dual-format contract. Add real PostgreSQL deployment-row migration coverage and execute the migration only after rollout validation.

### Versioned credential write path and rolling deployment gate

- [x] Add versioned AES-256-GCM write operations to the API-owned credential reader. Vault and deployment writers now serialize the strict v1 envelope and authenticate the owner plus pre-generated immutable row UUID; the same UUID is explicitly persisted by the database repository.
- [x] Switch new vault and private deployment writes to the v1 writer behind `SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS=true`. The default remains legacy writes so a new API replica cannot write a v1 value that an older, not-yet-drained replica cannot read during a rolling deployment. Opaque `nrn_live_` vault credentials retain their existing handling.
- [x] Add API controller and reader tests for row/context identity binding, versioned encryption, and the disabled-flag compatibility path. Expand the PostgreSQL rewrap integration scenario to create and migrate both a real vault row and a real deployed-workflow row.
- [x] Document the rollout sequence and historical-key retention requirements in the API README.
- [ ] Verify CI build/type/lint/migrations/tests for the consolidated changes. The preceding run was cancelled during workspace build by subsequent pushes; no green result is claimed.
- [ ] Enable the write flag only after every API replica and every external process reading these two tables has the dual-format reader. Keep the rewrapper disabled until that rollout is verified.

### Credential reader enforcement and CI build correction

- The latest completed CI run (#2275, commit `56d8b0f`) passed module-boundary, dependency-graph, generated-client and migration-history guards, then failed the workspace build because the rewrapper exports in `modules/application/src/maintenance.ts` had literal escaped newline characters. Replaced those malformed characters with real line breaks; the rewrapper exports are now valid TypeScript source.
- Removed the legacy process-key decryption fallback from `DeployedExecutionService`. Its deployment credential reader is now a required dependency, so a service composition that omits the dual-format reader fails closed rather than silently decrypting with the legacy helper. Added a regression test for the missing-reader case.
- Made the shared `VaultService` decoder dependency mandatory and removed its default legacy decrypt fallback. Updated service tests to provide an explicit decoder. This forces callers to declare their credential-reading policy and lets the workspace build/typecheck expose any stale compositions.
- Updated the API operations guide to require the dual-format reader in every API and non-API consumer before enabling v1 writes or running the rewrapper.
- Full CI verification of the consolidated changes is pending. In particular, check workspace build/typecheck for all `VaultService` call sites and run the complete PostgreSQL integration suite; no green result is claimed.
- Production rollout remains gated: keep `SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS` unset and do not run the rewrapper until every consumer is verified.

### Deployment credential integrity and mandatory vault reader follow-through

- CI for commit `23b4fee` reached workspace type-checking after the maintenance-source build correction. The only reported type error was the optional persisted `secretKey` passed to the now-required deployment reader.
- Added a runtime integrity gate in `DeployedExecutionService`: private deployments are rejected before decrypting or creating an execution unless the ciphertext, owner ID and immutable deployment ID are all present as strings. No non-null assertions or legacy fallback remain on that path.
- Added regression coverage for absent ciphertext, owner identity and deployment row identity. Missing records cannot reach workflow execution or execution-record creation.
- Audited the tracked TypeScript consumer paths for `VaultService`: the API runtime composition uses `DbVaultResolver`, which injects `credentialSecretReader.decryptVaultSecret`; no additional constructor callsites were found in the inspected API, DB, and module source trees. Revisited the legacy vault test fixture to include its persisted row ID.
- Latest source changes are committed, but their CI validation is pending. Re-run the complete workspace type-check, lint, build and PostgreSQL-backed test suite before treating the reader migration as verified.

## Deployment execution integrity follow-through

- Public deployments bypass secret-key authentication only; they still require a complete persisted owner ID, workflow ID, deployment row ID, and array-shaped workflow graph before an execution record can be created. The deployed execution service now rejects incomplete identities and malformed graph payloads before creating execution state, and uses the validated identity fields without non-null assertions.
- Regression coverage exercises missing public owner/workflow identity and malformed public graph nodes/edges. Private deployment credential validation remains separate and continues to fail closed before decryption.
- The API composition root injects the dual-format deployment reader into deployed execution, while runtime vault resolution injects the dual-format vault reader. Vault creation and deployment creation retain the rollout gate: versioned writes remain disabled unless `SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS=true`.
- Current CI run #2305 was superseded while the latest implementation commits were being pushed. Its workspace package build completed successfully, but type-check, lint, migration, and test steps were cancelled/skipped; the latest commits require a fresh CI run before validation can be claimed.
- Rewrapping remains operationally blocked until every production consumer and deployment environment is confirmed to support versioned envelopes and the keyring is provisioned. The inventory explicitly covers only the two known persisted stores and does not approve global key retirement.

## CI test-stage failures and remediation

- Latest full run against `986572a897b00d9c9ff2f6113f72cefef09fec9b`: workspace builds, TypeScript, lint, migration-history validation, and PostgreSQL migrations passed. Test stage failed with 5 failed files / 139 passed files (1,073 tests: 3 failed, 1,069 passed, 1 skipped).
- Fixed malformed literal backslash-n in the Node secret-encryption adapter test fixture, which caused a parser-level invalid Unicode escape.
- Canonicalized the API credential reader's opaque-token prefix check by importing `SECRET_PREFIX`; updated source-boundary test fixtures to avoid duplicating the literal.
- Fixed the PostgreSQL rewrap integration fixture to create the required Organization owner membership and remove it during cleanup, satisfying the database's owner-membership invariant.
- Updated the operational-health PostgreSQL composition fixture with the newly required vault/deployment versioned-envelope aggregate columns.
- Fixed the invitation-delivery integration key provider to return isolated key copies. The encryption adapter intentionally zeroizes key buffers returned by providers; returning the shared fixture buffer destroyed the key before the decrypt assertion.
- These remediations are committed but require a new full CI run. The invitation and rewrap PostgreSQL tests should be checked specifically in that run; no success is claimed yet.
- Public deployment graph validation remains in place. Versioned credential writes and maintenance rewrapping remain disabled pending the complete consumer and deployment-environment compatibility audit.

- Follow-up on the rewrap integration setup: the Organization row and its required Owner membership are now created in the same transaction, matching the deferred database invariant. Teardown also deletes the Organization in one transaction so the owner-membership invariant observes the cascade rather than an intermediate ownerless Organization.
- Rewrap integration fixture correction committed as `b9556c814906f39f5a8b0e9caac11404aad0d25a`; CI run #2318 is queued/pending for that SHA. The subsequent TODO update will trigger the final validation run.

## Deployment API credential and payload minimization

- Audited deployment metadata, creation, history-list, and deletion response paths. The previous handlers could return raw repository rows, which contain the persisted encrypted `secretKey` and, for list reads, the full workflow graph. Ciphertext is not plaintext, but it is still credential material and does not belong in routine metadata responses.
- `getDeploymentByWorkflowId` and `getALLDeploymentByWorkflowId` now select only the deployment metadata columns required by their consumers; neither query loads `secretKey`, `nodes`, or `edges`.
- Deployment creation and deletion repository operations now return an explicit metadata projection rather than full inserted/deleted rows.
- Controller responses apply a second explicit metadata projection for create, history-list, and delete paths. This protects the HTTP boundary even if a future repository implementation returns additional columns.
- Regression tests now assert metadata query projections omit credential and graph columns, creation/list/delete response bodies do not include secret ciphertext or graph data, and existing owner-scoping and response status behavior remains covered.
- Latest branch validation still needs to complete after these commits. Versioned writes and rewrapping remain disabled pending the complete consumer and deployment-environment compatibility audit.

## Vault list credential minimization

- Extended the API data-exposure audit to the vault list route. It previously returned full `secrets` rows, including encrypted `content`, `iv`, `tag`, and the owning user ID, even though the UI consumes only metadata.
- `getAllVaultSecrets` now performs a Drizzle projection of `id`, `name`, `createdAt`, and `updatedAt`, scoped to the authenticated user. It no longer selects credential ciphertext or legacy encryption columns.
- `listSecrets` applies a second HTTP response projection, so additional repository fields cannot silently become part of the public response.
- Added repository projection and controller regression coverage using deliberately populated ciphertext, IV, tag, and owner fields; the expected response contains only the vault metadata DTO.
- Together with deployment API response minimization, routine list/create/delete metadata routes no longer return persisted encrypted credential material. Runtime-only `findSecretByName` and deployment execution lookups still retrieve the credential fields required for authenticated decryption.

## Complete deployment repository metadata projection

- Continued the repository-level audit beyond the controller call sites. `getDeploymentsByUserId` was still loading complete deployment rows, and activation/deactivation updates used unqualified `returning()`. Both could expose persisted `secretKey`, graph nodes, and edges to downstream callers.
- Added a shared Drizzle column projection for deployment metadata and applied it to single/list-by-workflow reads, insert/delete returns, and activation/deactivation returns.
- Changed user deployment history to Drizzle's explicit `columns` selection, excluding credential and graph payloads at SQL selection time.
- Added repository regression coverage for user deployment list columns and both activation state-change return projections.
- The execution-only `getDeploymentById` remains intentionally separate: it must retrieve the private credential and graph for runtime authentication and execution, and it is not used as a metadata API response.



## Vault HTTP lookup query minimization

- The metadata-only reveal controller previously called the full credential lookup by ID. Although it returned only the secret name, the database query still loaded ciphertext and legacy IV/tag fields into the API process.
- Added `findSecretMetadataById`, an owner-scoped, bounded metadata projection selecting only ID, name, and timestamps. The HTTP reveal route now uses this query and retains its existing 404 behavior and name-only response.
- Kept the full `findSecretById` and `findSecretByName` methods for internal/runtime consumers that require encrypted credential material; no runtime decryption path was changed.
- Updated controller regression tests to assert the dedicated metadata lookup is used for successful, missing, and failing lookups.
- CI for the preceding deployment/vault projection commits was still executing at the last observation (build stage in progress); this follow-up commit set requires its own CI validation. No test success is claimed until that run completes.


## Vault runtime persistence projection

- Replaced the runtime resolver's broad `findSecretByName` row fetch with `findVaultSecretForResolution`, an explicitly projected query returning only the stable row ID, logical name, and encrypted content required for resolution.
- The resolver no longer hydrates the legacy IV/tag columns or other user/metadata fields into its process. Ownership remains enforced in the SQL predicate and the lookup is bounded to one row.
- Kept the broad legacy repository method available for any remaining internal compatibility consumers; the runtime service now depends on the narrower contract. Updated VaultService unit coverage to use the new repository seam and retain assertions for cache behavior, decryption, row-bound decoding, prefixed opaque credentials, and missing-secret behavior.
- The current CI run for the metadata-only HTTP lookup changes was in progress at the last observation. This additional projection change requires CI validation; no pass is claimed here.


## Deployment execution persistence contract

- **Implemented:** the database execution lookup now exposes a dedicated `DeploymentExecutionRecord` contract rather than `Partial<DeployedWorkflow>`. Its selected fields are exactly the persisted identity, visibility, credential, and graph required by the execution service. The API execution boundary now requires owner and workflow identity at the type level and models the credential as explicitly nullable; runtime validation remains in place for malformed persisted rows and fail-closed authorization.
- **Validation:** GitHub CI is running against the preceding vault projection commit; this contract change will trigger a new run when committed. No local test execution is available through the GitHub-only workflow used here.


## Persisted deployment graph validation

- **Implemented:** extracted a shared bounded deployment graph schema for request-time and persisted-data validation. It preserves editor metadata while validating node/edge structure, reserved and duplicate node IDs, endpoint membership, and the 500-node / 2,000-edge limits.
- **Execution enforcement:** deployed execution now validates the graph loaded from PostgreSQL before credential verification, execution-record creation, audit emission, or runtime invocation. Only the validated graph is passed to the runtime; malformed historical/manual rows fail closed with the existing invalid-deployment response.
- **Coverage added:** regression cases cover duplicate IDs, dangling edge references, malformed node records, and oversized persisted graphs. GitHub CI is the validation source; local test execution is not available in this repository workflow.

- **Additional enforcement:** the central `ExecuteWorkflowUseCase` now applies the same graph contract before constructing the runtime, protecting internal execution paths and any future caller that does not pass through the deployment HTTP controller. Invalid graphs fail before runtime initialization; valid editor metadata is retained.


## Durable execution terminal outcomes

- **Implemented:** execution persistence now represents the runtime pool's distinct `timeout` and `cancelled` outcomes rather than collapsing both into generic failure. PostgreSQL enum migration `0021_execution_terminal_outcomes` adds the states without rewriting existing rows.
- **Lifecycle invariant:** terminal status updates are conditional on the persisted row still being `pending` or `running`; the first terminal writer wins. Terminal transitions always persist `finishedAt` even when callers omit it. Duplicate/racing terminal writes cannot overwrite the original outcome or emit a second contradictory broadcast.
- **Runtime mapping:** internal execution maps pool timeout/cancellation states into their matching database outcomes. The authenticated status endpoint accepts the expanded enum.
- **Validation:** repository and service regression coverage plus PostgreSQL migration CI are required. No local execution was performed through the GitHub connector workflow.


## Execution lifecycle observability

- **Implemented:** execution metrics now report `pending`, `running`, `success`, `failed`, `timeout`, and `cancelled` independently. Operators and clients can distinguish queued work, active work, ordinary failures, deadline expiry, and explicit cancellation rather than treating timeout/cancellation as invisible terminal states.
- **Realtime consistency:** terminal status broadcasts now use the database-returned `finishedAt` and `result` values. This keeps realtime consumers aligned with the persisted record when the repository supplies a default completion timestamp or database-normalized result.
- **Coverage:** added repository regression coverage for the full lifecycle metric shape and for broadcasting the persisted terminal timestamp. CI validation is required; no local test run or green CI result is claimed.


## Accurate pending-to-running execution lifecycle

- **Implemented:** execution creation now persists `pending` rather than claiming the workflow is already running. Internal executions transition to `running` only when the bounded execution pool admits the task; executions waiting in the queue remain `pending`.
- **Deployed execution parity:** synchronous deployed workflows explicitly persist `running` immediately before invoking the workflow runtime. Both execution paths now share the same meaning for `pending` and `running`.
- **Why:** queue wait time was previously misreported as active execution time, making lifecycle metrics and operational diagnosis inaccurate. Correct state semantics are also a prerequisite for safe future worker leases and stale-execution recovery.
- **Coverage added:** repository insertion asserts the initial `pending` state; internal service tests assert queued work remains pending until capacity is available and transitions on admission; deployed execution tests assert the running transition precedes terminal success. CI validation remains outstanding; no local test result is claimed.

- **Race protection:** the repository now permits the `running` transition only from `pending`. A delayed worker-start update therefore cannot overwrite a concurrently persisted terminal outcome; rejected transitions do not emit realtime broadcasts. Added a regression test for this race.


## Replaceable workflow runtime integration

- **Implemented:** introduced `WorkflowRuntimePort` in core using Clarity-owned artifact, instance, execution, result, request, signal, and capability contracts. Application/domain consumers do not need Xiron DTOs or status names.
- **Provider selection:** added an explicit runtime provider resolver. It rejects duplicate provider IDs and fails closed when the configured provider is absent; there is no implicit fallback that could send an execution to a different engine.
- **Initial provider:** implemented Xiron as an isolated server-side adapter under `modules/core/src/adapters/runtimes/xiron-http.ts`. It maps Xiron's registration, instance, execution, result, cancellation, and signal API into the generic contract. It reports event streaming as unsupported until a real stream implementation is included.
- **Compatibility and safety:** provider-specific HTTP paths and DTOs remain inside the adapter. Requests use bearer auth, URL-encoded identifiers, abort propagation, bounded response reads, normalized status mapping that preserves raw provider status, and explicit retry classification. Xiron computes and validates its own canonical artifact hash; Clarity does not pass an unrelated generic digest as if it were Xiron's hash.
- **Architecture:** updated the target architecture and current-to-target map to require provider-neutral application contracts, explicit provider selection, immutable provider-scoped artifact references, and a documented artifact migration strategy. Xiron is still under active development; version/revision compatibility is pinned at the adapter boundary. A future provider can be added by implementing the same port without changing domain/application contracts.
- **Not yet integrated:** project/Assembly use cases and production execution routes still require wiring through the runtime resolver. The current repository has no Assembly domain module yet, so do not claim production execution has moved off the legacy runtime.
- **Tests added:** provider resolver tests cover explicit selection, fail-closed missing configuration, deterministic listing, and duplicate registration. Adapter tests cover artifact registration, provider mismatch, provisioning, normalized execution states, inspection/results, cancellation/signals, retry classification, malformed/oversized responses, URL encoding, and configuration validation. CI must complete before these changes are considered validated; no local test result is claimed.
- **Capability discipline:** the Xiron adapter advertises event streaming as unavailable until the adapter actually exposes a stream API. Callers must inspect capabilities and reject unsupported operations rather than infer behavior from provider identity.


## Xiron upstream reference and adapter correctness

- Added a dedicated integration reference for [xiron-runtime/xiron](https://github.com/xiron-runtime/xiron), including the exact upstream source revision inspected, the distinction between source review and a production compatibility pin, provider ownership boundaries, current adapter coverage, and production acceptance gates.
- Corrected the Xiron adapter's normalized status mapping so `suspended` remains distinct from `waiting`; these are separate states in Clarity's provider-neutral execution contract.
- Corrected adapter contract expectations: event streaming is not implemented by the current HTTP adapter and must remain advertised as unsupported until a real transport and normalized event contract are implemented.
- Expanded adapter regression coverage for suspended, waiting, timeout, and unknown states, and aligned the capability assertion with the implementation.
- Remaining: pin a production Xiron revision, implement provider-backed integration tests, validate tenant isolation and restart persistence, and add normalized event delivery before enabling event streaming. Do not route active application execution through the provider until the application composition and Assembly artifact lifecycle are implemented.


## Provider-neutral workflow launch orchestration

- Added `createWorkflowRuntimeApplication` in `modules/core/src/runtime/workflow-runtime-application.ts`. It resolves only the explicitly selected provider and coordinates artifact registration, instance provisioning, and execution start through `WorkflowRuntimePort`.
- Enforces artifact identity, a stable execution idempotency key, detached-execution capability, provider ownership on returned artifacts/instances, artifact revision consistency, and execution-to-instance consistency before returning a launch result.
- Propagates AbortSignal through each provider operation and stops before the next stage when cancellation is observed. Provider errors are returned unchanged; there is no implicit provider fallback.
- Added launch orchestration tests covering successful lifecycle ordering, missing provider, missing idempotency key, unsupported detached execution, provider error propagation, cross-provider resource rejection, artifact revision mismatch, abort between stages, and execution/instance mismatch.
- Exported the application service from the server-only core entry point. Xiron remains an adapter; application orchestration does not import Xiron DTOs or HTTP details.
- **Not production-integrated:** existing API execution still uses the legacy runtime composition. This service is a tested application boundary, not a claim that Assembly persistence, authorization, deployment mapping, or production routing has migrated.
- **Durability boundary:** this service does not implement retries, scheduling, leases, recovery, or compensation. The selected provider remains authoritative for durable execution. Callers must reuse the same idempotency key when retrying the same logical launch.


## Immutable Assembly artifact compilation

- Added `compileAssembly` in `modules/core/src/assemblies/assembly-artifact.ts` to validate workflow/revision identity, graph structure, unique node/edge IDs, and edge endpoints before producing a versioned immutable Assembly payload.
- Canonicalizes object keys and graph collection ordering, normalizes optional edge fields, and computes a SHA-256 content digest. Non-JSON values, non-finite numbers, cycles, and unsafe object keys are rejected instead of producing unstable hashes.
- Added tests for deterministic digests, content-change invalidation, identity and graph validation, duplicate IDs, missing endpoints, unsupported/cyclic data, and edge normalization.
- Exported the compiler through the server-only core entry point. The browser/client entry point does not expose Node crypto.
- **Format boundary:** `clarity-assembly-v1` is Clarity's canonical artifact format. The existing Xiron adapter currently accepts `xiron-assembly` only; a separately versioned, tested provider compiler/translator is required before this artifact can be registered with Xiron. Do not relabel or pass the canonical artifact directly to Xiron.
- **Remaining:** connect compilation to an authorized workflow-version snapshot, persist artifact digest and immutable revision metadata, implement provider-specific compilation, and integrate deployment launch only after those boundaries are tested.


## Persisted workflow-version Assembly artifacts

- Added nullable canonical artifact format, SHA-256 digest, and JSON payload fields to `workflow_versions`, with a database check constraint requiring the three fields to be written as one valid bundle.
- Added migration `0022_workflow_version_assembly_artifacts` and its Drizzle journal/snapshot metadata.
- Added an owner-authorized workflow-version read and a transactional, write-once artifact persistence operation. Repeated identical writes are idempotent; conflicting artifact replacement is rejected, including concurrent-write races.
- Added an API application service that loads the persisted version (not editor-supplied graph state), compiles it as `clarity-assembly-v1`, and persists the resulting digest and content against that exact version.
- Added application regression tests for authorized compilation, unauthorized/missing versions, malformed graph rejection, and persistence conflicts.
- Remaining: add provider-scoped compiled artifact references separately from canonical artifact content; connect deployment creation and execution to an explicitly selected provider only after provider compilation and compatibility checks exist. Xiron remains an adapter target, not a Clarity-owned durability implementation.


## Provider-scoped runtime artifact registry

- Added `workflow_runtime_artifacts`, keyed by immutable workflow-version identity, provider ID, and canonical Clarity digest. Provider format, remote artifact ID/revision, provider digest, and adapter metadata are stored separately from canonical Assembly content.
- Added migration `0023_workflow_runtime_artifacts`, journal registration, schema snapshot, foreign-key cascade, identity validation, unique idempotency index, and provider lookup index.
- Added owner-authorized repository operations that only accept provider mappings when the source workflow version already has the matching persisted `clarity-assembly-v1` digest. Existing identical mappings are idempotent; conflicting provider identity replacement is rejected, including unique-key races.
- Added API application service to persist a trusted runtime adapter registration reference against the canonical artifact digest. Added repository and application regression coverage for ownership, canonical-artifact prerequisites, identity separation, idempotency, and conflicts.
- Remaining: implement and validate provider-specific Assembly compilation; the current Xiron adapter still accepts `xiron-assembly` and must not receive the Clarity canonical payload directly. After compilation is available, connect deployment creation to a selected provider mapping and immutable workflow-version ID; preserve legacy deployment behavior until that migration is explicitly complete.


## Provider-specific Assembly compilation boundary

- **Implemented:** introduced `WorkflowArtifactCompilerPort`, an explicit compiler resolver, and a provider-neutral compilation application. A provider compiler receives only the canonical `clarity-assembly-v1` artifact and returns a distinct provider-format artifact.
- **Provenance:** the application validates the canonical SHA-256 digest, selected provider, source format, output target format, and unchanged workflow identity/revision. It returns the canonical source digest separately from the provider artifact digest.
- **Failure behavior:** missing compilers fail closed; duplicate provider registrations are rejected; provider compilation errors are preserved; cancellation is checked before and after compilation. The compiler boundary does not register remote artifacts, persist mappings, schedule work, or implement durability.
- **Coverage added:** tests exercise successful translation/provenance, missing providers, invalid canonical inputs, identity/revision mutation, invalid target formats, provider errors, cancellation, duplicate registration, and deterministic provider listing.
- **Not yet enabled:** no Xiron compiler is registered. The upstream Assembly syntax and supported node semantics have not yet been validated against a pinned Xiron revision. This abstraction deliberately creates the replaceable extension point without fabricating a compatible translation.
- **CI correction:** the previous CI run failed before type-check/tests because two API services imported `@repo/core/server` directly. Both now consume workflow artifact contracts through the `@repo/application/api` facade; the facade owns the core integration boundary.


## Xiron v1 Assembly compiler implementation

- **Implemented:** added a concrete Xiron Assembly compiler against the pinned upstream TypeScript SDK manifest contract at revision `68a30a4db6712e34f1d30af386914efff1472ed7`. The output is an `xiron/v1` `Assembly` manifest containing `capabilities` and `bindings`, matching the upstream `AssemblyManifest`, `CapabilityManifest`, `BindingManifest`, and `ValueRefManifest` shapes.
- **Extensibility:** Clarity node semantics are supplied through explicit node translators keyed by node type; edge semantics are supplied through an explicit edge translator. Unsupported node types fail closed. No guessed executor, input/output mapping, or implicit ordering is introduced.
- **Validation:** validates canonical source identity, revision, digest, graph endpoints, duplicate node/edge identities, translator outputs, and cancellation. Provider output is deterministically serialized and content-addressed.
- **Coverage added:** tests cover the manifest structure, deterministic output, unsupported nodes, node/edge translator failures, malformed source graphs, duplicate translator registration, and cancellation.
- **Runtime status:** compiler is exported and can be registered with the existing provider compiler resolver. It is not automatically enabled for all Clarity node types; production node translators must be implemented and validated against each node's actual execution semantics.


## Workflow version to provider registration orchestration

- **Implemented:** added an API application service that composes canonical version compilation/persistence, provider-specific compilation, explicit runtime resolution, remote artifact registration, and immutable provider mapping persistence.
- **Safety:** requires an explicit provider ID, validates compiler/runtime provider agreement and artifact-registration capability, checks cancellation before side effects, and refuses to persist references returned by a different provider.
- **Failure handling:** provider compilation or registration failures stop the pipeline before mapping persistence. Canonical and provider artifact digests remain separate. The provider mapping remains owner-authorized and write-once through the existing DB repository.
- **Coverage added:** tests exercise the successful pipeline, missing compiler/runtime, unsupported node translation, runtime registration failure, provider mismatch, missing registration capability, and pre-side-effect cancellation.
- **Operational note:** if remote registration succeeds but the subsequent database write fails, the remote artifact may remain registered without a Clarity mapping. Registration should therefore be idempotent at the provider boundary; cleanup/compensation is a follow-up once provider deletion semantics are confirmed.


## Xiron compiler source-integrity and binding validation

- **Implemented:** Xiron compilation now recomputes the canonical Clarity artifact digest from the exact immutable content and configuration before translation. A well-formed but stale or forged digest is rejected.
- **Graph validation:** validates duplicate identities and dangling endpoints before digest comparison, preserving actionable structural errors.
- **Contract validation:** node translators must return unique, valid Xiron input/output ports. Edge mappings must target declared target inputs and use supported structured value-reference kinds; capability-result references must point to a declared source result port.
- **Serialization safety:** rejects cycles, non-finite numbers, non-plain objects, unsafe object keys, and non-JSON values in canonical source or provider translation output.
- **Coverage added:** regression cases cover digest tampering, undeclared target inputs, undeclared source outputs, and canonical fixture generation through the production Assembly compiler.
- **CI:** validation is running for the latest implementation; no test/build success is claimed until GitHub Actions completes.


## Immutable workflow version pinning for deployments

- **Schema:** deployments now carry nullable `workflowVersionId` and `runtimeArtifactId` references. A database check requires both references to be present or both absent; foreign keys restrict deletion of artifacts/versions still used by a deployment.
- **Deployment API:** accepts `workflowVersionNumber` and `runtimeProviderId` together. Existing callers that omit both retain the legacy deployment path.
- **Persistence:** deployment creation verifies the caller owns the workflow, resolves the exact immutable version, requires its persisted `clarity-assembly-v1` artifact, checks the submitted executable graph against that canonical artifact, and resolves a provider mapping for the same canonical digest before writing the pin. Pin validation failures return HTTP 409 and do not create a deployment.
- **Execution projection:** deployed execution reads now include the immutable version and runtime artifact row IDs without exposing them in public deployment metadata.
- **Regression coverage:** database tests cover successful pinning, missing mappings, incomplete pin input, graph mismatch, and execution projection; API tests cover pair validation and forwarding.
- **Remaining integration:** deployed execution still uses the legacy graph executor. The persisted provider pin is groundwork for a separately gated runtime-backed execution path; do not silently switch existing deployments.


## Provider-backed deployed execution and outcome reconciliation

- **Execution identity:** migration `0025_execution_runtime_identity` persists provider ID, runtime instance ID, runtime execution ID, and the last observed provider status on each Clarity execution. A database check requires the three identity fields to be either all null or all non-empty; a unique provider/instance/execution index prevents duplicate external identity attachment.
- **Deployment hydration:** the execution-only deployment query joins the pinned provider artifact mapping and projects a normalized provider-neutral artifact reference. Public deployment metadata remains unchanged and excludes provider resource IDs.
- **Launch path:** deployments with immutable version/runtime pins provision the already-registered provider artifact and start a detached runtime execution using the Clarity execution ID as the idempotency and correlation key. They do not recompile or re-register the artifact.
- **Fail-closed routing:** a pinned deployment never falls back to the legacy graph executor when its provider is unavailable or cannot satisfy required capabilities. Legacy deployments without version pins retain the existing graph execution path.
- **Persistence compensation:** provider execution identity is an immutable first-writer-wins attachment scoped to the owned active Clarity execution. If Clarity cannot persist the provider execution identity or running state after the provider accepted work, the service attempts provider cancellation and records a failed Clarity outcome.
- **Outcome reconciliation:** authenticated execution reads inspect the provider execution, verify instance/execution identity, retrieve terminal results when supported, and persist success/failure/timeout/cancelled outcomes through the existing first-terminal-writer-wins repository transition.
- **Configuration:** Xiron is enabled only when `WORKFLOW_RUNTIME_PROVIDER_ID=xiron`, `XIRON_RUNTIME_BASE_URL`, and `XIRON_RUNTIME_TOKEN` are all configured. Partial configuration produces an empty provider registry; pinned execution fails closed.
- **Background reconciliation:** migration `0026_runtime_execution_reconciliation_leases` adds fenced lease token/expiry fields, an eligibility index, and a lease-pair constraint. A bounded worker claims active provider executions using PostgreSQL `FOR UPDATE SKIP LOCKED`, reconciles in bounded parallel groups, and releases only its own lease. Expired leases are reclaimable after process failure.
- **Lifecycle integration:** the API starts the worker only when a runtime provider is explicitly configured and stops it before disposing the owned database pool. Polling, batch size, concurrency, lease duration, and retry backoff are configurable.
- **Coverage:** added launch, configuration, reconciliation, durable claim/release, retry/backoff, and provider mismatch regression tests.
- **Build correction:** API composition now adapts the database's nullable `finishedAt` field to the reconciliation service contract, omitting the timestamp when the persistence layer returns `null`. This preserves database nullability without weakening the application contract. CI run #2594 exposed this declaration-generation mismatch; the correction is committed and awaits CI revalidation.
- **Remaining:** configure and validate Xiron against a deployed non-production instance; implement authenticated cancellation/retry controls and reconciliation backlog alerting before production rollout. Event streaming remains unsupported by the current Xiron adapter; authenticated reads and the background worker both reconcile provider state.

## CI type-contract remediation — 2026-12-27

- **CI diagnosis:** run [#2596](https://github.com/the-mindful-dude/clarity-make/actions/runs/52171702567) completed workspace package builds and failed API type checking; lint, migration application, and tests were skipped. The compiler reported six errors across graph adaptation, terminal-status narrowing, deployment persistence nullability, reconciliation callback nullability, and Zod issue forwarding.
- **Corrections committed on `dev`:** adapted the validated legacy graph at the Runtime constructor boundary without weakening the persisted graph schema; narrowed reconciliation terminal statuses; normalized nullable `finishedAt` in the authenticated execution-read reconciliation callback; guarded the nullable deployment insert result; and translated nested graph validation issues into the current Zod custom-issue contract.
- **Why:** these changes restore explicit boundaries between permissive editor/persistence data and strict runtime/application contracts. They preserve nullable database semantics and avoid asserting terminal outcomes where none exist.
- **Validation:** awaiting CI for the correction commits. No type-check, lint, migration, or test success is claimed until the new run completes.
- **Runtime reference:** Xiron remains the external runtime target, upstream repository: https://github.com/xiron-runtime/xiron. Clarity retains provider-neutral runtime contracts and does not duplicate provider durability/recovery logic.

## CI webhook configuration boundary correction — 2026-12-28

- **Diagnosis:** CI run [#2605](https://github.com/the-mindful-dude/clarity-make/actions/runs/52299049411) passed workspace package builds and repository boundary/migration checks, then failed API type checking at webhook configuration injection. The trigger node's configuration is optional in the validated graph type, so passing it directly as the target of `Object.assign` was not type-safe.
- **Correction:** the execution use case now rejects a webhook trigger with no configuration object before injecting sanitized request data. This preserves the required webhook input behavior and avoids fabricating an incomplete runtime configuration.
- **Validation:** commit `f07b701b22b89502a5d6e6cf9780e50361bc8b2b` is on `dev`; its CI run has not yet been confirmed. No test or type-check success is claimed.
- **Next:** after the type-check gate is green, implement provider-neutral authenticated cancellation using the existing owner-scoped execution lookup, cancellation capability, and conditional terminal transition. The runtime remains authoritative for cancellation execution and durability.


## Provider-backed execution cancellation — 2026-12-28

- Implemented an owner-scoped cancellation application service and authenticated `POST /api/v1/executions/:executionId/cancel` endpoint for provider-backed executions.
- Cancellation requires a complete persisted provider/instance/execution identity and provider cancellation capability. Provider-returned identities are verified before any state mutation.
- Clarity marks an execution cancelled only after the provider confirms the cancelled terminal state. Asynchronous cancellation remains active and is completed by the existing reconciliation worker.
- Database first-terminal-writer semantics protect completion/cancellation races; already-cancelled requests are idempotent. Non-owner requests return 404.
- Added service tests for owner isolation, terminal-state rejection, missing identity, capability checks, asynchronous acceptance, provider identity mismatch, race handling, and idempotency.
- Validation: CI run #2607 was active while this change was prepared; the cancellation implementation requires the subsequent CI run for typecheck and test confirmation.


## Xiron provider request deadlines — 2026-12-28

- Added a configurable Xiron HTTP request deadline (30-second default; accepted range 1–120 seconds).
- The deadline remains active through response-body consumption, not only until response headers arrive. Caller aborts are preserved and distinguished from adapter timeout and ordinary transport failures.
- Added regression coverage for deadline expiry, caller cancellation, timeout configuration bounds, and corrected the malformed-envelope test fixture so it actually omits the required `data` property.
- Updated the Xiron integration reference with timeout semantics and the ownership boundary.
- Validation gate: the preceding CI run passed builds, type checking, lint, and migrations, but the full test suite failed (32 failures across 13 files; 1,178 tests passed). The timeout change must be checked in the next CI run; the pre-existing suite failures remain a separate remediation task.


### Xiron HTTP request deadline follow-up (2026-12-28)
- Corrected the malformed leading-path separator regular expression in the Xiron HTTP adapter that blocked workspace compilation.
- Extended the request-deadline regression test to cover a response whose headers resolve but whose body stream stalls, ensuring the timeout remains effective through body consumption.
- Validation: CI run #2610 stopped at the core package build due to the malformed regular expression; downstream checks were skipped. A new CI run is required after this correction.


### Runtime integrity hardening (2026-12-28)
- Hardened runtime execution identity idempotency: a fallback database read is accepted only when provider, instance, and execution IDs all match the requested identity. Conflicting rows fail closed even if a repository/query adapter returns an unexpected row.
- Hardened immutable workflow artifact persistence by verifying that the loaded version belongs to the requested workflow and has the exact requested version number before accepting or writing its artifact.
- Validation: GitHub Actions will run against the resulting commit. Existing tests will be aligned separately to the established graph and immutable-artifact contracts.


### Runtime integrity regression fixtures (2026-12-28)
- Updated immutable Assembly tests to use valid edge endpoints, and changed the Xiron determinism test to compile a reordered source graph into a fresh canonical artifact rather than tampering with an existing digest.
- Aligned compiler error assertions with the capability-translation validation boundary.
- Updated vault controller tests to mock and assert the metadata-only lookup, preserving the no-secret-material HTTP contract.
- Updated public execution fixtures to satisfy the non-empty deployment graph schema and the deployment repository assertion for the explicit nullable runtime artifact projection.
- Isolated the registration abort assertion from earlier calls within the same test.
- Validation remains pending in GitHub Actions.


### Test isolation corrections (2026-12-28)
- Excluded test source files from the API production-source scan so test-only imports cannot be reported as active middleware wiring.
- Changed the asynchronous execution-redaction test to wait for the terminal failed-state write, rather than the earlier running-state write, before asserting error logging.
- These changes correct test observation boundaries without altering production middleware or execution behavior.


### CI regression remediation — 2026-12-28
- Corrected API test database mocks to expose the new immutable runtime-execution identity attachment dependency, preventing mocked legacy deployment requests from failing during service construction.
- Updated workflow-version persistence fixtures to include the persisted workflow/version identity now checked by the repository before accepting an immutable artifact.
- Updated the deployment execution-projection fixture to include all newly selected runtime-artifact metadata columns, preserving assertions against the actual projection contract.
- Made the reconciliation-lease repository test provide the required database connection setting before importing the database client; the test uses an isolated mock transaction and does not connect to that URL.
- Validation: CI run #2615 identified these regressions (22 test failures; 1,190 passed). The fixes require a new CI run; no success is claimed.


## Per-execution reconciliation scheduling — 2026-12-28

- **Implemented:** reconciliation claims now retain their fenced lease until a per-execution next-inspection deadline. Active provider executions use the configured polling interval; retryable inspection/persistence failures use the configured retry-initial delay; non-retryable failures are throttled at the configured retry maximum instead of being hot-looped.
- **Safety:** scheduled deferral preserves the current lease token and changes only its expiry. Once expired, a new claimant atomically replaces the token; stale claimants remain unable to release or modify a newer lease. Immediate release remains in place for terminal outcomes.
- **Configuration:** `RUNTIME_RECONCILIATION_POLL_INTERVAL_MS`, `RUNTIME_RECONCILIATION_RETRY_INITIAL_MS`, and `RUNTIME_RECONCILIATION_RETRY_MAX_MS` are validated against bounded values and wired into the worker.
- **Coverage:** added repository assertions for deferred fenced leases and invalid delays, plus worker assertions for active polling and retryable-failure scheduling. Corrected the immutable artifact test to assert the repository current workflow/version identity rejection message.
- **Why:** prevents repeated provider inspection on every supervisor tick while keeping retry scheduling in Clarity reconciliation; provider execution durability and workflow retry policy remain external-runtime responsibilities.
- **Validation:** awaiting GitHub Actions for type checking, lint, migration checks, and the full test suite.


## Exponential reconciliation retry backoff — 2026-12-28

- Added a non-negative, database-constrained per-execution reconciliation failure counter and migration `0027_runtime_reconciliation_failure_count`.
- Claims now return the persisted counter. Retryable inspection failures atomically increment it under the current fencing token; successful inspections reset it. The counter is capped at 30 to avoid unbounded growth.
- Replaced fixed retry delay with capped exponential backoff (initial delay doubled per consecutive retryable failure, bounded by the configured maximum). Non-retryable failures remain throttled at the maximum; active executions continue using the polling interval.
- Added worker and repository regression coverage for exponential/capped delay calculation, counter propagation, increment/reset behavior, and existing lease semantics.
- Why: reduces repeated provider pressure during sustained outages while preserving per-execution scheduling, fenced ownership, and the external runtime's responsibility for workflow durability/retries.
- Validation: pending GitHub Actions for type checking, lint, migration application, and the full test suite.


## Runtime reconciliation operational health — 2026-12-28

- Added a PostgreSQL aggregate reader for active, due, leased, expired-lease and retrying provider executions, including oldest due age and maximum consecutive failure depth. Execution, workflow, tenant, provider-instance identifiers and fencing tokens are excluded from its projection.
- Integrated reconciliation pressure into the authenticated operational-health snapshot with warning signals for expired leases, stale due backlog and retry volume, plus a critical signal for excessive consecutive failure depth.
- Added regression coverage for aggregate decoding, sensitive-column exclusion and signal generation.
- Why: makes sustained provider outages and stalled reconciliation visible without moving workflow durability into Clarity or exposing execution-level data.
- Validation: CI run #2621 had passed migration history and workspace build; final checks remain pending.


## CI regression fixtures — 2026-12-28 (reconciliation health)

- Corrected the reconciliation-lease test's database URL fallback to handle an explicitly empty environment variable, not only an undefined one.
- Updated the deployment execution-projection test to assert the existing active-state field selected by the owner-scoped production query.
- Why: the previous CI run passed workspace build, type checking, lint and migrations, then failed on these two test fixture mismatches. These corrections align test setup/assertions with runtime behavior; they do not alter production query semantics.
- Validation: the subsequent CI run is checking the aggregate reconciliation health implementation; this fixture correction requires its own CI confirmation.


## Reconciliation health deployment configuration — 2026-12-28

- Corrected the PostgreSQL persistence adapter call to provide the required empty bind-value array for its parameter-free aggregate query.
- Added strict parsing for three optional deployment overrides: due-backlog age, retrying-execution count, and maximum consecutive failure count. Malformed, negative, unsafe-integer, and zero due-age values fail startup rather than silently reverting to defaults.
- Wired the parsed thresholds into the authenticated operational-health reader and documented defaults/semantics in `.env.example`.
- Added parser regression coverage for valid overrides, defaults, malformed numeric forms, unsafe integers, and invalid due-age values.
- Why: makes operational alerts tunable per deployment while preserving deterministic defaults and preventing typoed configuration from silently weakening monitoring.
- Validation: awaiting GitHub Actions on the resulting commit.


## Prometheus operational-health metrics — 2026-12-28

- Added an authenticated `GET /internal/ops/metrics` endpoint alongside the existing JSON health snapshot.
- Exposes Prometheus text exposition format with aggregate health state, last successful sample timestamp, and observed/threshold gauges for active operational signals. Signal labels are limited to fixed component, code, and severity values; no execution, tenant, provider-instance, or secret identifiers are emitted.
- Reuses the existing dedicated bearer credential, rate limiter, fail-closed reader behavior, and no-store response policy.
- Added HTTP regression coverage for authentication, exposition content type, signal values/thresholds, and normalized reader failures.
- Why: enables standard Prometheus scraping and downstream alert rules without introducing an unconfigured notification destination or duplicating health evaluation.
- Validation: awaiting GitHub Actions.


### Follow-up CI corrections — 2026-12-28
- CI run [#52308705825](https://github.com/the-mindful-dude/clarity-make/actions/runs/52308705825) completed workspace compilation and identified that the environment parser returned a fully required `Pick` despite supporting omitted overrides; it also exposed readonly mutation in the temporary accumulator. The parser now returns a partial pick and uses a matching partial accumulator.
- Added the missing Prometheus exposition renderer used by the new authenticated metrics route, including Prometheus label escaping and bounded signal dimensions.
- Validation: the next CI run must confirm application build, API typecheck, lint, migration checks, and tests.


### Prometheus health gauge semantics — 2026-12-28
- Corrected the primary Prometheus health gauge to emit a numeric 1 for healthy and 0 for degraded, matching its HELP contract and enabling straightforward alert expressions. The previous status-label representation incorrectly emitted 1 for both states.
- Updated the route regression assertion to verify the degraded value is zero.
- Why: monitoring systems need an unambiguous scalar health signal; signal-specific observed/threshold gauges remain available for diagnosis.


### Prometheus subsystem gauges — 2026-12-28
- Extended the scrape output beyond active alerts to publish every finite numeric aggregate from event outbox, invitation delivery, projection rebuild, key rotation, legacy-secret inventory, and runtime reconciliation snapshots.
- Metric names are derived only from fixed snapshot field names; values remain aggregate-only and no execution, tenant, provider-instance, event-payload, or credential labels are introduced.
- Added regression assertions for queue backlog and runtime reconciliation gauges.
- Why: operators need trendable baseline queue and worker metrics, not only threshold breaches, to build capacity dashboards and detect gradual degradation before alert thresholds fire.


### Metrics route regression fixture correction — 2026-12-28
- Replaced literal escaped newline tokens accidentally written into the Prometheus route test source with actual line breaks. The tokens occurred between object properties and assertions, where they are invalid TypeScript syntax.
- Why: ensure the HTTP integration coverage is executable by the workspace test/typecheck pipeline rather than merely present in source.
- Validation: GitHub Actions on the corrected commit.


### Prometheus test source formatting correction — 2026-12-28
- Corrected escaped newline text in the metrics integration test into actual source line breaks, including the snapshot fixture and metric assertions. The previous automated replacement did not match the single-backslash representation; this commit applies the exact source correction.
- Why: restore syntactically valid TypeScript before CI validation.


### Wire deployment thresholds into API composition — 2026-12-28
- Connected the strict reconciliation-threshold environment parser to the API's PostgreSQL operational-health reader construction. The parser had been imported but was not passed to the reader, so documented deployment overrides were not affecting runtime thresholds.
- Why: ensure operators can actually tune due-age, retry-count, and failure-depth alert thresholds per deployment; parser validation now runs when the protected health endpoint is enabled.
- Validation: GitHub Actions on the latest branch commit.


### Reconciliation permanent-failure visibility — 2026-12-28
- Changed reconciliation failure accounting to increment the persisted consecutive-failure counter for both retryable and non-retryable inspection/persistence failures.
- Non-retryable failures remain throttled at the configured maximum delay; retryable failures retain capped exponential backoff.
- Added worker regression coverage verifying non-retryable provider inspection failures are counted and scheduled at the maximum delay.
- Why: previously permanent failures were deferred without incrementing the counter, allowing repeated unsupported/invalid executions to remain invisible to the aggregate maximum-failure health signal.
- Validation: GitHub Actions on the resulting commit.


### Runtime reconciliation lease-fence confirmation — 2026-12-28
- The reconciliation worker now treats a rejected lease release/update as an incomplete batch instead of silently reporting success.
- The worker retains lease-token fencing and reports retryable batch failure when persistence does not confirm release/scheduling.
- Added regression coverage for false lease-release results.
- Why: a stale or expired lease can reject a release without throwing; ignoring the boolean allowed the worker to report successful completion despite an unconfirmed durable next-inspection schedule.
- Validation: GitHub Actions on the resulting commit.


### Provider result consistency and null-output preservation — 2026-12-28
- Reconciliation now verifies that a retrieved result's terminal status matches the preceding authoritative execution inspection; mismatched provider snapshots are rejected before persistence.
- Explicit `null` output is preserved as a legitimate result instead of being replaced by the error envelope or synthetic provider metadata.
- Added regression coverage for status disagreement and null output persistence.
- Why: prevents inconsistent provider reads from committing a contradictory terminal outcome and preserves the exact semantics of valid JSON-null workflow results.
- Validation: GitHub Actions triggered for this commit; completion is pending.


### Reconciliation persistence result semantics — 2026-12-28
- Preserve an explicit `null` result returned by the persistence layer instead of replacing it with the provider result.
- Normalize valid completion timestamps to ISO-8601 and omit invalid provider timestamps from the returned reconciliation outcome.
- Added regression coverage for persisted null values and invalid timestamps.
- Why: the reconciliation response must reflect the durable record exactly and must not expose malformed completion metadata.
- Validation: CI run triggered for this commit; pending.


### Immediate deployed-runtime terminal reconciliation — 2026-12-28
- Replaced the deployed execution path's bespoke immediate-terminal persistence with the shared provider reconciliation service.
- Immediate completion now verifies inspected and retrieved provider identities/statuses, preserves null outputs, and validates completion timestamps through the same code used by the durable worker.
- Provider inspection/result retrieval failures now return a pending-reconciliation response without incorrectly writing a terminal outcome; the persisted runtime identity remains available to background reconciliation.
- Added deployed-runtime regression tests for retrieval failure and explicit null output.
- Why: immediate and asynchronous completion must enforce identical provider consistency and persistence semantics.
- Validation: CI triggered for this commit; pending.


### Provider transport exception handling — 2026-12-28
- Wrapped provider inspection and result retrieval calls in explicit error boundaries.
- Unexpected provider transport exceptions now become typed, retryable reconciliation failures instead of escaping the service as unclassified exceptions.
- Added regression tests proving neither inspection nor result retrieval exceptions can persist a terminal execution outcome.
- Why: immediate deployed execution and background reconciliation share this service; both require consistent retry classification for provider transport faults.
- Validation: CI triggered for the latest implementation; pending.


### Execution transition conflict classification — 2026-12-28
- Added a typed `ExecutionStateConflictError` for failed compare-and-set transitions where the owned execution still exists but has already moved to another state.
- The repository now performs an ownership-scoped read after a rejected update, preserving existing not-found behavior for missing or unauthorized records.
- Reconciliation maps transition conflicts to non-retryable `RUNTIME_EXECUTION_STATE_CHANGED`; transient persistence errors remain retryable.
- Added repository and reconciliation regression tests for terminal-winner races and missing-record behavior.
- Why: a stale provider observation must not be retried as though the database were unavailable after another terminal transition has already won.
- Validation: CI triggered; pending.


### Pending-state regression protection — 2026-12-28
- Restricted explicit `pending` status writes to rows that are already pending, matching the existing first-transition compare-and-set policy.
- Prevented a caller from resetting a running or terminal execution to pending through the general status repository method.
- Added regression coverage for active and terminal rows.
- Why: pending is an initialization state, not a valid backward lifecycle transition; allowing it unconditionally could reopen completed work and invalidate its audit history.
- Validation: CI triggered; pending.


### Reconciliation lease handling after terminal race — 2026-12-28
- Updated the reconciliation worker to recognize `RUNTIME_EXECUTION_STATE_CHANGED` as a completed compare-and-set race rather than a provider failure.
- The worker no longer attempts to release a lease that the winning terminal database update has already cleared.
- Added a worker regression test proving the batch completes without a false lease-release failure while other claims continue to be scheduled normally.
- Why: a successful competing cancellation/completion must not create spurious worker backoff or stale lease operations.
- Validation: CI triggered; pending.


### Reconciliation lease fencing at terminal persistence — 2026-12-29
- Added an optional expected reconciliation lease token to execution status persistence. Worker-originated terminal writes include the claim token in the SQL compare-and-set predicate; immediate deployed-runtime reconciliation remains compatible without a worker lease.
- Added typed lease-conflict classification when the execution exists but its fencing token has been replaced. The worker treats lease loss as non-retryable for that stale claim and does not release or reschedule a newer owner's lease.
- Removed the early return from worker finalization so a stale lease skip cannot suppress an unexpected callback exception.
- Why: provider inspection and result retrieval can outlive a lease. Fencing lease release alone is insufficient; the terminal database write itself must reject stale workers.
- Validation: GitHub Actions required for the resulting commit.


### Lease fencing CI correction and classification coverage — 2026-12-29
- Corrected the malformed literal newline in the API entrypoint import introduced in the operational-health threshold wiring; this was the cause of the latest CI build failure, not a lease-fencing type error.
- Added service-level regression coverage for mapping a replaced lease token to non-retryable lease loss.
- Normalized the worker finalization block while preserving the rule that stale claimants skip release and active claimants release only their own token.
- Why: restore a compilable API entrypoint and verify the service's lease-loss contract independently of repository and worker tests.
- Validation: rerun CI on the updated head; previous run failed during workspace build at apps/api/src/index.ts line 23.


### Avoid duplicate release after terminal reconciliation — 2026-12-29
- Updated the worker to recognize that a successful terminal persistence already clears the reconciliation lease in the same database update.
- The worker now skips a redundant release using the invalidated token; non-terminal claims still receive their scheduled release and retry bookkeeping.
- Updated the worker regression expectation to require release only for the still-running execution.
- Why: the previous flow could treat a successful terminal reconciliation as an incomplete batch because the subsequent release correctly returned false after the terminal write had cleared the token.
- Validation: CI triggered on the updated branch head.


### Reject expired reconciliation leases at terminal persistence — 2026-12-29
- Extended worker-originated terminal compare-and-set writes to require both the expected fencing token and a lease expiry later than the write's captured timestamp.
- Expanded the ownership-scoped conflict read to classify an expired or missing lease as `EXECUTION_LEASE_CONFLICT`, even when no replacement claimant has yet changed the token.
- Added regression coverage proving a worker with a matching but expired token cannot persist a terminal outcome.
- Why: token replacement protects against a newer claimant, but token equality alone does not prove a lease is still valid. Expiry must be enforced by the same atomic SQL update that persists the terminal state.
- Validation: GitHub Actions required; no local database-backed test environment is available through the repository connection.


### Align reconciliation snapshot with nullable database lease state — 2026-12-29
- Updated the reconciliation snapshot contract to accept the nullable lease-token value returned by the execution database row.
- Why: the API type check identified a mismatch between the persisted nullable column and the service snapshot type at the controller boundary. A missing lease is a valid state for non-worker/immediate reconciliation and must be represented without an unsafe cast.
- Validation: the next GitHub Actions run must confirm the type correction and the expired-lease fencing changes.


### Protect active executions from deletion — 2026-12-29
- Restricted single-execution deletion to terminal records and return a typed conflict when the target remains pending or running.
- Restricted workflow bulk deletion to terminal history and return the actual deleted count; active provider executions remain available for cancellation and reconciliation.
- Added repository regression coverage for active deletion rejection, terminal deletion, and bulk terminal cleanup. Updated the API response to report the cleanup count.
- Why: deleting an active row while its external provider execution continues can orphan work and discard the lease/reconciliation record needed to converge state.
- Validation: GitHub Actions required.

- API deletion now returns HTTP 409 with `EXECUTION_ACTIVE` when a single pending/running execution is targeted, directing callers to cancel it before removal.


### Execution lifecycle conflict responses — 2026-12-29
- Corrected the execution controller's malformed escaped newline in its database import, restoring valid TypeScript source.
- Added a shared typed-conflict response mapper and applied it to execution status updates and deletion: active deletion, competing terminal transitions, and lost reconciliation leases now return HTTP 409 with stable machine-readable codes instead of generic HTTP 500 responses.
- Repaired literal escaped newline sequences in the execution repository regression test declarations so the test source is parseable.
- Why: lifecycle conflicts are expected concurrency outcomes, not server faults. Explicit conflict responses let internal callers and clients distinguish stale state/ownership from genuine persistence failures.
- Validation: GitHub Actions required for type checking, lint, and the complete test suite.

- Applied the same typed HTTP 409 mapping to internal-runtime status updates so terminal-state races and stale reconciliation leases are not misreported as HTTP 500 failures.


### CI regression repair — 2026-12-29
- Corrected literal escaped newlines that made the operational-health test unparsable.
- Updated reconciliation tests to assert the intended atomic terminal-lease invalidation behavior and to isolate provider timestamp validation from a mock persistence timestamp.
- Updated the deployment projection contract test for the runtime artifact metadata now returned by the repository.
- Extracted HTTP lifecycle-conflict mapping into a dependency-light module so its unit tests do not initialize the API controller and database configuration.
- Why: the latest CI run exposed stale test expectations and a test-module parse error after the recent lifecycle work. These corrections align the suite with the current runtime contract and keep unit tests isolated.


### Cancellation/completion race reconciliation — 2026-12-29
- Extended provider-backed cancellation to detect provider-terminal outcomes (succeeded, failed, timed out) returned while cancellation is in flight.
- Added an injected reconciliation callback; the API controller routes these outcomes through the existing provider inspection/result retrieval and terminal persistence service.
- The cancellation endpoint returns the reconciled terminal outcome immediately when persistence succeeds. If inspection/reconciliation is unavailable, it retains HTTP 202 and leaves durable recovery to the existing reconciliation worker.
- Added tests for immediate provider-completion reconciliation and safe fallback to asynchronous acceptance.
- Why: a provider completion racing with cancellation should not remain stale in Clarity until the next polling interval, while the existing database compare-and-set must continue deciding the terminal winner.


### Deployed runtime startup failure containment — 2026-12-29
- Wrapped provider instance provisioning and detached execution startup so thrown adapter/provider exceptions are converted into the existing persisted launch-failure response rather than escaping the service with an active pending execution.
- Validate non-empty provider execution ID and raw provider status before attaching runtime identity.
- Added regression coverage for thrown provisioning/start calls and malformed provider identity responses.
- Why: the provider port is asynchronous and adapters may throw despite the Result contract; an unhandled exception could strand a Clarity execution in pending state and bypass the normal failure projection.


### Runtime startup/cancellation identity race — 2026-12-29
- Relaxed runtime identity attachment so an owned execution can receive its provider identity even if a concurrent cancellation or other terminal transition wins before the provider start response is persisted. The update does not modify execution status or terminal timestamps; identity conflicts and ownership checks remain enforced.
- The deployed execution service now inspects the persisted status returned by identity attachment. If cancellation already won, it immediately attempts provider cancellation after the identity becomes durable and returns a cancelled response without writing running status.
- Added repository and API regression tests, including provider cancellation failure handling.
- Why: provider startup may succeed concurrently with cancellation before Clarity has the provider execution ID. Persisting the identity after the terminal transition closes the discoverability gap and enables immediate compensation without resurrecting the execution.


### Runtime identity persistence follow-up — 2026-12-29
- Corrected the identity attachment predicate to permit attaching a provider execution identity after a terminal state has already won. Ownership, workflow identity, and empty-or-identical identity constraints remain in place; the update does not modify lifecycle status.
- Widened the reconciliation persistence result contract to accept the repository's nullable `finishedAt` field, matching the actual database record type.
- Added a repository regression test for attaching a previously unknown provider identity to a cancelled execution.
- Why: CI type-checking exposed a nullable timestamp mismatch, and code review of the startup/cancellation path found the active-only predicate still blocked the intended terminal-race recovery. This closes both defects.


### CI build repair — 2026-12-29
- Restored the execution repository source to its pre-change contents after the latest CI build exposed an accidentally duplicated module body. The runtime identity attachment implementation already supported attaching identity to terminal records when identity was empty; the prior follow-up incorrectly treated this as missing and introduced the duplicate content.
- Retained the targeted repository regression test and nullable reconciliation timestamp contract correction.
- Why: duplicate declarations prevented the database package from building, so this repair restores a valid module boundary before further lifecycle work.


### Reconciliation CI assertion and test isolation repair — 2026-12-29
- Corrected worker tests to reflect the actual lease lifecycle: each provider-failure claim is independently rescheduled, while a terminal database transition atomically clears its lease and therefore must not be released again.
- Isolated the lease repository unit test from the legacy shared package's environment initialization by mocking the only imported runtime action constants.
- Why: the latest CI run passed workspace build, type checking, lint, and migrations, but the test stage exposed two stale release-count expectations and one test-module environment initialization failure. These changes correct the assertions to match the worker's persistence contract and keep the repository unit test independent of unrelated runtime configuration.
- Validation: rerun full GitHub Actions workflow on the resulting commit.


### Reconciliation lease test isolation follow-up — 2026-12-29
- Mocked the database broadcast adapter's authentication dependency in the lease repository unit test. The repository test already mocked the database client and shared action constants, but importing the repository also evaluates its broadcast module, which imports the auth client and requires deployment environment configuration.
- Why: the latest CI run reported one failed suite before test execution (`Missing environment variable`); the other 162 suites and 1,253 tests passed. This isolates the repository unit test from external auth configuration rather than weakening runtime configuration validation.
- Validation: full CI rerun required.

### Provider startup idempotency gate — 2026-12-29
- Added an explicit optional idempotentExecutionStart runtime capability and made pinned deployed execution require an affirmative provider guarantee before provisioning or starting work.
- Added regression coverage proving providers without the guarantee are rejected before any external side effect.
- Verified the pinned Xiron source: its HTTP request DTO accepts attempt_id and logical_operation_id, but the handler does not pass them to Instance.Execute; that method generates fresh execution identities. The Xiron adapter therefore does not advertise idempotent startup.
- Updated the Xiron integration reference with source-level evidence and the exact upstream acceptance condition. Xiron remains the replaceable provider; the external repository is referenced, not modified.
- Why: retrying or failing an ambiguous start without provider-side deduplication can create duplicate external executions or leave Clarity reporting a false terminal outcome. Failing closed is safer until Xiron honors stable caller identity and proves replay behavior.
- Validation: CI required; the previous run was still in progress when this change was prepared.
- Follow-up: Xiron's adapter now explicitly advertises idempotentExecutionStart=false, and its contract test asserts the negative capability rather than relying on an omitted optional field.

### Xiron identity-field semantic alignment — 2026-12-29
- Corrected the adapter mapping so Clarity's stable idempotency key maps to Xiron's `logical_operation_id`, not the per-invocation `attempt_id`; trace correlation is no longer misrepresented as an idempotency identity.
- Added adapter regression coverage for distinct idempotency and trace values, plus a case where trace correlation alone does not create a logical operation identity.
- Updated the provider port documentation and Xiron integration reference using the upstream `89304c4` source review. The Xiron capability remains explicitly non-idempotent because its HTTP handler currently drops the identity fields before calling `Instance.Execute`.
- Why: identity semantics must remain correct across provider boundaries, and a request field declaration alone is not proof of durable deduplication.
- Validation: CI for the preceding head is still in progress; this change requires a new full CI run.
 
### Bounded retry for idempotent provider startup — 2026-12-29
- Added a shared deployed-start helper that retries provider-classified transient Result failures up to three attempts with bounded exponential backoff.
- Wired pinned runtime startup through the helper. Every retry reuses the same immutable request and Clarity execution ID as the idempotency key; non-retryable provider errors return immediately.
- Added service regression tests for a timed-out first response followed by successful replay, stable idempotency identity across attempts, and no retry for non-retryable errors.
- Why: once a provider explicitly guarantees durable deduplication, transient transport failures can be retried safely instead of failing a launch that may already have been accepted. The capability gate remains mandatory, and Clarity does not add a scheduler or persist a second retry queue.
- Validation: CI required for this commit; retries are bounded to three synchronous start attempts.

 
### Provider compensation failure semantics — 2026-12-29
- Centralized best-effort cancellation for a provider execution whose local identity or running-state persistence fails.
- Cancellation is considered successful only when the provider returns an affirmative success result; rejected Result values and thrown errors are logged with provider, Clarity execution, instance, and runtime execution identities.
- If identity persistence fails and provider cancellation cannot be confirmed, the API no longer writes a false terminal failure. It returns an explicit cleanup-required response with the identities needed for operator recovery.
- If identity persistence succeeded but running-state persistence and provider cancellation both fail, the execution remains non-terminal and eligible for the existing reconciliation worker.
- Added regression tests for rejected cancellation results in both persistence-failure paths.
- Why: a failed cancellation does not prove that external work stopped. Terminalizing the local record would conceal potentially active provider work and, when identity is durable, remove it from reconciliation.
- Validation: GitHub Actions required for this commit; local execution is unavailable in this repository session.


### Compensation helper initialization correction — 2026-12-29
- Moved the provider-compensation helper before the identity-attachment handler that invokes it, eliminating a temporal-dead-zone reference.
- Diagnosed the preceding GitHub Actions failure from the actual type-check log: TS2448/TS2454 in deployed-execution.service.ts. Workspace build and all preceding CI boundary checks passed; tests were skipped after type checking failed.
- Retained the compensation regression tests for rejected provider cancellation results during both identity and running-state persistence failures.
- Why: the previous implementation's error handler could not safely execute because its helper was initialized later in the same scope. The corrected declaration order restores the intended compensation and recovery behavior.
- Validation: full CI rerun required.


### Provider cancellation confirmation and startup/cancellation race — 2026-12-29
- Tightened compensation success criteria: provider cancellation must return the exact instance and execution identities and a terminal cancelled status. Accepted-but-running and mismatched responses are not treated as successful cleanup.
- Applied the same confirmation rule when a local cancellation wins while provider startup is in flight. Failed, ambiguous, mismatched, or thrown provider cancellation now returns an explicit cleanup-required response with the provider identity instead of implying that cleanup completed.
- Added regression tests for asynchronous cancellation acceptance and mismatched execution identity.
- Corrected the Xiron integration lifecycle documentation to describe actual cancellation-confirmation behavior rather than claiming that every persistence failure is terminalized.
- Why: providers may acknowledge a cancellation request while work is still running. Treating acceptance as completion can conceal orphaned external executions.
- Validation: CI required for this commit.


### Durable provider cleanup recovery — 2026-12-29
- Added a persisted `runtime_cleanup_required` intent. Cancellation transitions set it when provider identity exists; identity attachment to an already-cancelled execution sets it atomically.
- Extended the existing SKIP LOCKED reconciliation claim to include cancelled rows carrying cleanup intent, reusing lease fencing and bounded retry counters.
- Extended the worker to inspect provider state, cancel active external work, and require matching provider/instance/execution identity plus terminal provider state before clearing cleanup intent. Asynchronous cancellation acknowledgements remain queued for retry.
- Added migration 0028, Drizzle snapshot/journal updates, and worker/repository regression tests.
- Why: terminal local cancellation previously removed executions from reconciliation even when provider startup was still in flight. This closes that recovery gap without introducing another scheduler or duplicating provider retry semantics.
- Validation: CI required; no passing result claimed until migration and worker checks complete.


### Runtime cancelled-execution cleanup observability

- Status: **Implemented; CI validation pending**. The aggregate runtime reconciliation health reader separately measures cancelled executions with persisted provider-cleanup intent: backlog count, retrying count, maximum failure depth, and oldest cleanup age. The consolidated health snapshot emits threshold-based warning/critical signals, and the authenticated Prometheus endpoint exposes aggregate gauges without execution identifiers or lease data. Regression coverage extends SQL aggregation, consolidated health signals, and metrics exposition.
- Rationale: cancelled executions can remain pending provider cleanup after Clarity commits its terminal state. Excluding them from active reconciliation metrics made this recovery queue operationally invisible.
- Xiron remains subject to its documented provider identity-propagation and idempotent-start acceptance gates; this health work does not claim those upstream capabilities are implemented.

- Runtime reconciliation indexing: migration `0028` has been narrowed to cancelled rows with `runtime_cleanup_required = true` and a complete runtime execution identity; active pending/running work remains covered by migration `0026`'s existing due index. Regression assertion updated for cancellation-after-identity cleanup intent.

- Migration validation follow-up: PostgreSQL rejected migration `0028` because its partial-index predicate referenced the newly added `cancelled` enum value before that enum value was committed. The cleanup index now filters on the persisted cleanup-intent flag and non-null runtime execution identity only; the flag is cancellation-specific, so the index remains scoped without depending on enum transaction visibility.

- Lease fencing hardening: reconciliation lease release now requires both the exact token and an unexpired lease deadline. This prevents a slow worker from rescheduling or clearing cleanup intent after its ownership window expires.


- Reconciliation clock authority: lease claim eligibility, lease expiry assignment, retry scheduling, and release fencing now use PostgreSQL `clock_timestamp()` by default. Explicit claim timestamps remain available only for deterministic tests, avoiding cross-replica wall-clock skew in production lease ownership.

- Lease conflict classification: when a terminal compare-and-set fails for an active execution, the repository now checks matching lease expiry against PostgreSQL `clock_timestamp()` rather than the API replica's local wall clock.


### Provider cleanup retry classification and lease regression corrections — 2026-12-31
- Treat a provider cancellation acknowledgement that still reports an active execution as a retryable cleanup state; preserve the durable cleanup intent and apply bounded exponential backoff instead of parking it at the maximum permanent-failure delay.
- Align repository regression assertions with the SQL-derived cleanup flag and PostgreSQL-clock lease-expiry classification. Retry deadline assertions now reject host-generated `Date` values.
- Why: cancellation acknowledgement is not proof of termination. Active provider work must remain eligible for prompt recovery, and lease tests must assert the database-clock contract actually used in production.
- Validation: GitHub Actions type-check, lint, migration validation and full test suite are required on the resulting commit.


### Runtime reconciliation lease renewal
- Added token-fenced lease renewal using PostgreSQL `clock_timestamp()`, restricted to matching unexpired claims that remain eligible for active reconciliation or cancelled-provider cleanup.
- Wired per-claim worker heartbeats at one-third of the lease duration. Failed renewal prevents non-terminal workers from releasing or rescheduling claims they may no longer own; terminal writes retain their existing database compare-and-set fence.
- Added repository and worker regression coverage for database-clock renewal, invalid durations, long-running provider operations, heartbeat shutdown, and ownership loss.
- Why: provider inspection and result retrieval can outlast the initial lease. Renewal reduces duplicate provider work while preserving stale-worker fencing and the external runtime's ownership of retries.
- Xiron remains a replaceable provider; its upstream identity-propagation and idempotent-start gates are unchanged.
- Validation: GitHub Actions required for the PR head.

### Preserve provider cleanup records during execution deletion — 2026-12-31
- Guard single-execution deletion with `runtime_cleanup_required = false`; return a stable HTTP 409 conflict when provider cleanup remains outstanding.
- Exclude cleanup-required rows from workflow-wide terminal-history deletion and return `cleanupPendingCount` so clients can distinguish retained recovery records from deleted history.
- Add repository regression tests for single and bulk deletion behavior.
- Why: deleting a locally cancelled execution before provider termination is confirmed removes the provider identity and durable recovery intent, potentially orphaning external work.
- The guard is part of the SQL DELETE predicate, not a read-then-delete check. The existing reconciliation worker remains responsible for confirming provider termination.
- Validation: GitHub Actions required for this direct `dev` commit.

### Cleanup retry-depth alert threshold — 2026-12-31
- Added a dedicated configurable warning threshold for cancelled executions repeatedly awaiting provider cleanup, separate from the total cleanup backlog and maximum per-execution failure depth.
- Added strict environment parsing, consolidated health signaling, regression coverage, and the deployment variable reference in operational monitoring documentation.
- Rationale: a cleanup queue can have many shallow retries or a single deeply failing item; separate signals distinguish aggregate retry pressure from the worst individual recovery path.


### Cleanup retry threshold regression correction — 2026-12-31
- Corrected the consolidated-health fixture to exceed the configured retry threshold (6 observed against 5), matching the production rule that signals are emitted only when observed values are greater than the threshold.
- Added Prometheus exposition assertions for cleanup retry count and maximum cleanup failure depth, ensuring the aggregate retry metrics remain externally observable.
- Why: the initial regression fixture expected a warning for a value below its configured threshold. The production comparison was correct; the test data did not represent a threshold breach.
- Validation: the preceding CI run completed build, type-check, lint and migrations successfully; 1,282 tests passed and one operational-health assertion failed. A full rerun is required after this correction.


### Cleanup retry threshold CI fixture correction — 2026-12-31
- Corrected both PostgreSQL health-reader and consolidated-health fixtures to report six cleanup retries, matching their assertions and exceeding the default warning threshold of five.
- Why: the previous fixture only changed the expected value; its SQL mock and consolidated snapshot still reported two retries, so the real threshold signal correctly remained absent.
- Validation: rerun full GitHub Actions workflow after this commit.


### Integrate main-only test changes into dev — 2026-12-31
- Resolved the two PR #10 add/add conflicts by retaining the more complete `dev` versions of `legacy-secret-encryption-rewrap.test.ts` and `assembly-artifact.test.ts`; both include every test present on `main`, plus additional regression coverage.
- Recorded `main` as the second parent of a merge commit on `dev`, preserving the existing `dev` tree and all six main-only commits without rewriting either branch.
- Why: the divergence was limited to these two test files; the `dev` copies were strict functional supersets, so keeping them avoids dropping coverage while recording ancestry and removing the PR's behind-branch condition.
- Validation: CI is required on the merge commit; PR merge remains a separate action and is not performed here.


### Close computed-import gaps in module client-boundary analysis — 2026-12-31
- Extended the TypeScript AST dependency extractor to retain computed `import(...)` and `require(...)` calls instead of silently dropping them.
- Client-entry dependency traversal now fails closed on unresolved runtime module names and reports the importing file and line. Literal imports continue through normal package/source resolution.
- Extended the checker's executable parser self-test to cover computed imports.
- Why: the existing graph checker could prove only statically named dependencies; a computed runtime import reachable from a browser-safe entry could bypass its server-only dependency guarantee.
- Validation: the checker self-test runs as part of the CI dependency-graph step; full CI is required on this commit.


### Xiron Assembly binding determinism — 2026-12-31
- Reject provider compilation when more than one edge assigns the same target capability input, including assignments arriving on separate edges.
- Added a regression test covering two upstream capabilities competing to populate one target input.
- Why: duplicate producers make input resolution dependent on provider execution/manifest ordering. Failing closed keeps the generated Xiron manifest deterministic and prevents ambiguous dataflow.
- Validation: CI build, type-check, lint, and migration checks passed; the first full test run exposed an invalid test fixture (missing required operation config), now corrected before rerunning.


### Runtime artifact registration preflight — 2026-12-31
- Resolve and validate the selected provider's compiler and runtime, including matching provider identity and artifact-registration capability, before compiling and persisting the canonical Assembly.
- Normalize the provider ID once and use that value consistently for compiler selection, runtime selection, and registration.
- Added regression coverage proving unavailable/mismatched provider configuration and unsupported registration capability do not persist a canonical artifact, and whitespace-normalized provider selection works end-to-end.
- Why: configuration errors should fail before durable canonical-artifact writes; otherwise a failed provider registration can leave misleading partial lifecycle state. Provider selection must also be consistent across independently registered compiler/runtime ports.
- Validation: full GitHub Actions workflow required on this direct `dev` commit.


### Reuse immutable provider artifact registrations — 2026-12-31
- Added an owner-scoped lookup for the provider mapping associated with a persisted workflow version. Registration now checks the mapping against the canonical artifact digest and returns its existing provider reference without recompiling or issuing another remote registration request.
- Treat a stored mapping with a different canonical digest as an integrity failure; never silently adopt a provider artifact from another source revision.
- Added regression coverage for mapping reuse, digest mismatch rejection, and the absence of compiler/provider side effects on the reuse path.
- Corrected the Xiron duplicate-binding fixture to declare its source result port explicitly, so the test reaches the intended duplicate-target validation instead of failing earlier source-port validation.
- Why: repeated registration requests should be idempotent at the application boundary and avoid unnecessary provider API calls, while preserving canonical provenance and deterministic compiler validation.
- Validation: full GitHub Actions workflow required on this direct `dev` commit.

### Runtime deployment integrity — persisted provider mapping verification

- Hardened execution-time deployment reads so a provider mapping is exposed only when it belongs to the deployment's exact immutable workflow version and its canonical digest matches that version.
- Added repository regression assertions for the version and mapping joins. Existing deployed-runtime tests verify provisioning uses the persisted provider reference without re-registration.
- Why: a stale or inconsistent mapping must fail closed rather than provision an artifact registered from another workflow version.
- Validation: full GitHub Actions workflow required on this direct `dev` commit.

### Verify provider artifact digest at deployment provisioning — 2026-12-31
- Extended the deployed execution identity check to compare the provider-returned artifact digest with the digest pinned in the deployment mapping whenever the pin contains one.
- Added a regression test proving a provider that provisions the correct artifact ID/revision but returns a different digest is rejected before execution startup or identity attachment.
- Why: artifact ID and revision checks alone do not prove content identity when a provider exposes a digest. A deployment must not execute a provider artifact whose immutable content fingerprint differs from its stored pin.
- Validation: full GitHub Actions workflow required on this direct `dev` commit.

### Fence deployment execution reads to same-workflow Assembly versions — 2026-12-31
- Tightened the deployment execution projection's workflow-version join: the pinned version must belong to the deployment's workflow and use the supported `clarity-assembly-v1` canonical format before a provider mapping can be exposed.
- Extended repository regression coverage to assert that both the workflow-version and provider-mapping joins carry explicit predicates.
- Why: the mapping's version ID and digest alone are insufficient protection against malformed cross-workflow references or a version row using an unsupported artifact format. Execution reads now fail closed for either condition.
- Validation: CI will run on this direct `dev` commit.


### Enforce deployment/provider artifact version pairing in PostgreSQL — 2026-12-31
- Added a composite foreign key from deployed workflow `(runtime_artifact_id, workflow_version_id)` to the provider mapping's `(id, workflow_version_id)`, backed by a unique index on the referenced pair.
- Added a migration preflight that aborts with a clear error if existing deployment rows contain a mismatched provider mapping/version pair; no deployment data is silently rewritten.
- Kept the paired-null check and individual references, while expressing the composite ownership invariant in the Drizzle schema and migration snapshot.
- Why: read-time provenance checks fail closed, but only a database constraint prevents other write paths from persisting cross-version provider artifact references.
- Validation: migration-history, schema build/typecheck, PostgreSQL migration application, and full test suite are required on this direct `dev` commit.


### PostgreSQL regression coverage for deployment artifact/version ownership — 2026-12-31
- Added a database-backed integration test that creates two immutable workflow versions and their provider mappings, proves a deployment cannot pair version A with version B's provider mapping, and then proves the matching pair is accepted.
- The test runs against the CI PostgreSQL database and skips only when `DATABASE_URL` is absent, following the repository's existing integration-test convention.
- Why: migration application verifies DDL compatibility, while this test verifies the actual referential invariant and its valid-write path against PostgreSQL.
- Validation: full CI required on this direct `dev` commit.


### Enforce deployment/workflow-version ownership in PostgreSQL — 2026-12-31
- Added a composite foreign key from deployment `(workflow_id, workflow_version_id)` to the exact owning workflow-version pair, backed by a unique index on `workflow_versions(workflow_id, id)`.
- Added a migration preflight that aborts rather than silently accepting or rewriting any existing deployment pinned to another workflow's version.
- Extended PostgreSQL integration coverage to distinguish cross-workflow version pins from cross-version provider mappings and to verify the valid pair remains insertable. The fixture creates two workflows, two versions of the deployment workflow, and three provider mappings to exercise both constraints independently.
- Why: the provider-mapping constraint ensures mapping/version agreement but does not ensure the pinned version belongs to the deployment's workflow. This closes that separate persistence-level integrity gap.
- Validation: migration-history, schema build/typecheck, PostgreSQL migration application, and full test suite are required on this direct `dev` commit.


### PostgreSQL provenance fixture owner-membership correction — 2026-12-31
- Create the organization and its required Owner membership in one SQL statement in the deployment provenance integration fixture.
- Why: the database enforces an organization-owner invariant at transaction commit, so creating the organization in a standalone autocommit statement fails before workflow/version constraints can be exercised. A single statement makes the fixture satisfy the real tenant invariant without weakening production constraints.
- Validation: preceding CI completed build, type-check, lint and migrations successfully; the PostgreSQL-backed test failed during fixture setup. Full CI rerun required after this correction.


### Enforce immutable provider artifact registrations in PostgreSQL — 2026-12-31
- Added migration `0031` with a database trigger that rejects updates to `workflow_runtime_artifacts`; deletion remains governed by deployment foreign keys and workflow-version lifecycle cascades.
- Extended the PostgreSQL provenance integration test to attempt a provider artifact identity replacement and verify the original artifact ID remains unchanged.
- Why: application persistence already treats provider mappings as immutable, but direct SQL or future write paths could otherwise rewrite the remote artifact identity after a deployment pins it. The database now enforces the same invariant at the persistence boundary.
- Validation: CI migration-history, migration application, and PostgreSQL integration checks required on the resulting direct `dev` commits.


### Enforce canonical workflow-version artifact immutability in PostgreSQL — 2026-12-31
- Added migration `0032` with a trigger that permits the initial canonical artifact attachment but rejects later changes to its format, digest, or JSON content.
- Extended the PostgreSQL provenance integration test to attach a valid canonical artifact, attempt to replace its digest, and verify the original digest remains persisted.
- Why: the repository already enforces write-once canonical artifacts in application code, but SQL-level updates could otherwise invalidate the provenance used by provider mappings and deployments. The database now independently protects the canonical source of that provenance.
- Validation: migration-history, migration-application, type-check, lint, and PostgreSQL integration CI required after the current commit series.

- The same trigger also freezes the version's source identity (`workflow_id`, `version_number`) and graph (`nodes`, `edges`) after canonical compilation. This prevents the stored digest from becoming detached from the source graph it represents.
- Added a PostgreSQL assertion that attempts to mutate the source nodes after compilation and verifies the original graph remains unchanged.


### Enforce execution/workflow-version ownership in PostgreSQL — 2026-12-31
- Replaced the scalar execution-to-version foreign key with a composite foreign key over `(workflow_id, workflow_version_id)`, referencing the exact owning pair in `workflow_versions`.
- Added migration `0033` with a preflight that aborts if existing execution rows pin a version belonging to another workflow; legacy rows with a null version remain supported.
- Added PostgreSQL integration coverage for rejected cross-workflow pins, accepted matching pins, and accepted legacy unpinned executions.
- Why: application-level ownership checks in execution creation do not protect direct SQL, maintenance scripts, or future repository paths. The database now independently guarantees that an execution's immutable version belongs to its workflow.
- Validation: run migration-history checks, PostgreSQL migration application, type-check, lint, and the full CI test suite on this direct `dev` change.


### Enforce workflow owner identity on executions and deployments — 2026-12-31
- Added a unique `(id, user_id)` workflow key and composite foreign keys from executions and deployed workflows to that owner identity.
- Added migration `0034` with fail-closed preflight checks for existing execution/deployment rows whose user differs from the workflow owner.
- Updated Drizzle schemas, migration journal, and snapshot metadata.
- Expanded PostgreSQL integration coverage to reject cross-owner execution and deployment writes while retaining valid owner writes.
- Corrected prior integration assertions to account for the persistence adapter's intentional sanitization of database constraint errors; tests now assert rejection without depending on internal PostgreSQL constraint names.
- Why: independent workflow and user foreign keys only prove both records exist. They do not prove the user owns the referenced workflow. Composite constraints enforce that relationship in PostgreSQL.
- Validation: migration-history, migration-application, type-check, lint, and PostgreSQL test results are required before considering this invariant verified.


### FND-044 implementation progress — 2026-12-31

- Added the provider-neutral `GitHubRepositoryPort` in core for installation inspection, repository discovery/creation, branch-head inspection, commit comparison, and expected-head-fenced file commits. Installation access tokens remain private to the adapter and are not represented in domain contracts.
- Added the Project GitHub binding/synchronization contract with organization installation identity, dedicated repository identity, default and selected branches, Assembly path, last successful commit and Project revision, sync status/revision, and structured conflict information.
- Added revision-fenced state transitions: a sync starts only from the expected persisted sync revision and known remote head; completion must match the Project revision captured at start; unresolved conflicts cannot be cleared by a new sync attempt; conflict recording preserves the last successful checkpoint.
- Added unit coverage for successful start/completion, stale sync revisions, unexpected remote heads, stale Project revision completion, divergence recording, and conflict non-bypass.
- Why: the core provider boundary prevents GitHub SDK coupling, while the domain state machine prevents concurrent or stale synchronization attempts from overwriting a newer Project or remote repository state.
- Remaining: durable PostgreSQL organization-installation and one-to-one repository binding, migration/snapshot, authorization-aware application operations, concrete GitHub adapter, and API composition. FND-044 remains in progress; this slice is not an end-to-end integration.


### FND-044 implementation progress — durable repository binding and PostgreSQL adapter

- Added migration `0035_project_github_repository_bindings.sql` and Drizzle schemas for Organization GitHub App installation projections and Project repository bindings.
- Added a globally unique installation identity, one binding per Project, one Project per GitHub repository, and installation-scoped repository-name uniqueness.
- Added composite foreign keys tying each binding to its exact workflow-backed Project, Workspace, Organization, and the installation registered to that Organization. Added database checks for sync lifecycle, revisions, commit SHAs, branch names, repository identity, and conflict-state consistency.
- Added `createPostgresProjectGitHubSyncAdapter` with membership/role authorization, idempotent connect behavior, optimistic sync revision and remote-head compare-and-swap, revision-pinned completion, conflict/failure recording, and guarded disconnect.
- Registered the sync port in the Projects module and wired its PostgreSQL adapter into the default application composition. Added authenticated application operations to inspect and disconnect a Project's binding.
- Added PostgreSQL integration coverage for unique repository ownership, cross-Organization rejection, and durable sync checkpoints, plus adapter tests for authorization and compare-and-swap behavior.
- Why: the repository relationship and synchronization lifecycle now have durable persistence and application-level access controls, rather than remaining contract-only. The provider API adapter and installation lifecycle/webhook handling are still required before remote GitHub operations can be considered end-to-end.


### FND-044 — GitHub App installation lifecycle projection

- Added a transactionally persisted webhook delivery ledger keyed by GitHub delivery ID, including collision detection for reused IDs.
- Added provider timestamp ordering so delayed webhook deliveries cannot reverse newer installation state.
- Added suspend, unsuspend, and uninstall transitions. Suspension fences in-flight sync revisions and marks bindings failed; uninstall disconnects bindings without deleting repository identity or sync history.
- Added a PostgreSQL lifecycle adapter and regression tests for atomic changes, duplicates, delivery-ID collisions, stale events, and invalid input.
- Webhook signature verification remains an HTTP/provider-boundary responsibility; this adapter accepts only events already verified against the raw request body.
- Why: lifecycle events must stop unsafe repository writes, tolerate webhook retries, and preserve linkage for recovery after uninstall.


### FND-044 — Signed GitHub App installation webhook ingress

- Added an API route mounted before the global JSON parser so GitHub's exact raw request bytes remain available for HMAC verification.
- Verifies `X-Hub-Signature-256` using SHA-256 HMAC and constant-time digest comparison; validates event type, delivery UUID, action, installation ID, and provider timestamp before application dispatch.
- Fails closed when the webhook secret is missing or weak, rejects unsupported/malformed payloads, and returns retryable 503 responses for persistence failures without exposing internal error details.
- Added HTTP-level tests for valid signatures, invalid signatures, unsupported events, malformed payloads, missing secrets, weak secrets, and normalized persistence errors.
- Why: a lifecycle projection must only accept authentic GitHub deliveries. Raw-body verification at the HTTP boundary closes the trust gap left by the persistence adapter's verified-event contract.


### FND-044 — Organization-scoped GitHub App installation registration

- Added an installation-registration port and PostgreSQL adapter for server-verified GitHub App installation metadata.
- Registration requires an authenticated Organization owner/admin and supports safe refresh of the same installation association.
- The upsert refuses installation-ID reassignment across Organizations and rejects provider timestamps older than the persisted projection.
- Exposed the registration operation through the application facade and Projects module; added adapter tests for authorization, reassignment, stale metadata, invalid account types, and persistence failure.
- Why: lifecycle events can only update a trusted installation projection after an initial, explicitly authorized Organization association exists.
- Integration boundary: caller must obtain installation metadata from a server-side GitHub API request using the GitHub App credential flow. Browser-supplied metadata is not trusted.


### FND-044 — GitHub App installation provider verification

- Added a native GitHub App provider adapter that signs short-lived RS256 App JWTs and calls GitHub's authenticated installation endpoint.
- Added an authenticated Organization installation verification endpoint. It obtains installation identity from GitHub rather than trusting browser-supplied account metadata, then delegates the association to the application authorization/persistence boundary.
- Rejects User installations, malformed IDs, mismatched provider identities, and provider failures; never issues, caches, or returns installation access tokens.
- Added cryptographic/provider tests and documented server credential environment variables.
- Why: the installation association must be backed by the GitHub App's own credentials before it can activate repository integration.

### FND-044 — GitHub App ingress and credential hardening follow-up
- Corrected the installation verification route's bearer-token parser so it accepts standard HTTP whitespace between the Bearer scheme and credential; strengthened the JWT test to require the three dot-separated compact-token segments.
- Corrected webhook-secret configuration semantics: an empty or unset value now consistently disables processing with HTTP 503, while a non-empty secret shorter than 32 characters or padded with whitespace is rejected at startup.
- Fixed literal escaped-newline sequences in API route mounting so the raw-body webhook route is actually registered before Express JSON parsing; cleaned duplicate GitHub App environment entries.
- Why: the installation association and signed webhook code must be reachable and must distinguish disabled configuration from invalid credentials. These defects were found by reviewing the integrated API entry point and the CI test failures, not by adding tests alone.
- Validation: awaiting the full GitHub Actions workflow after this correction batch.

### FND-044 — Installation-scoped repository discovery
- Implemented installation access-token exchange using a short-lived GitHub App JWT; the token is held only inside the provider adapter.
- Added bounded pagination of installation repositories, strict provider-response validation, normalized owner metadata, and safe error mapping.
- Added an authenticated Organization-scoped repository discovery endpoint. It re-verifies the installation and repeats the Organization registration operation before listing, so current Owner/Admin authorization and installation uniqueness are enforced on every request.
- Added provider and HTTP route regression tests for token exchange, repository metadata, malformed provider payloads, and authorization-before-discovery.
- Why: repository selection must be based on the repositories actually accessible to the verified installation, not browser-supplied repository names or IDs. This establishes that trusted discovery boundary before Project binding is implemented.
- Validation: awaiting CI for this implementation batch.

### FND-044 — Repository discovery provider trust-boundary correction
- Corrected the installation-token exchange test's JWT assertion: the mock had been matching literal backslash characters instead of the three compact-JWT segments, causing the provider test to fail before exercising repository discovery.
- Tightened GitHub repository response validation so `full_name` must exactly match the verified owner login and repository name, and `html_url` must be the canonical URL for that full name. Bounded default-branch metadata length.
- Added a regression case for inconsistent owner/full-name metadata.
- Why: repository selection must not accept internally inconsistent provider identity fields, and the test must validate the actual JWT authorization format rather than an incorrectly escaped pattern.
- Validation: previous CI had 170/171 test files and 1325/1326 tests passing; the single failure was this mock assertion. Re-run CI is required for the correction.

### FND-044 — Verified Project repository connection
- Added an application-facade operation for connecting a Project GitHub binding; it authenticates the actor and delegates persistence to the existing Project GitHub sync port.
- Added installation-scoped branch lookup using a short-lived installation token. The provider returns only the verified commit SHA and never exposes the token.
- Added `POST /api/v1/organizations/:organizationId/projects/:projectId/github/connection`. The route re-verifies the installation association, selects repository identity from installation-scoped GitHub discovery, rejects unavailable or archived repositories, verifies the requested branch with GitHub, validates the relative Assembly path, and only then invokes the application operation.
- The existing PostgreSQL adapter remains the final authorization boundary: Project workspace-admin membership, Organization Owner/Admin membership, active installation, and installation Organization ownership are checked in the persistence query.
- Added route tests for successful verified connection and rejection of repositories not granted to the installation, plus provider tests for branch-head lookup and missing branches.
- Why: repository discovery alone does not establish a Project binding. This completes the secure selection-to-persistence path while keeping provider credentials and untrusted browser metadata outside the domain boundary.
- Validation: CI queued after implementation; awaiting workflow results.


### FND-044 — Enforce complete Git ref validation at the persistence boundary
- Replaced the selected-branch regex-only check with the existing Git-ref validator for both the selected branch and provider-reported default branch.
- Applied the same validation when decoding persisted bindings, and revalidated the Assembly path on read so malformed legacy or externally written rows fail closed.
- Added regression coverage for forbidden Git ref sequences, hidden path components, lockfile suffixes, control characters, whitespace, and invalid default-branch metadata; assertions verify rejection occurs before any database query.
- Why: the API route's provider lookup is not the final trust boundary. Direct application callers and persisted rows must obey Git ref syntax independently, preventing invalid refs from entering future synchronization operations.
- Validation: full GitHub Actions workflow required for this direct `dev` change.


### FND-044 — Reject malformed Git refs at HTTP ingress
- Added Git-ref validation to the Project connection request schema, using the same prohibited characters and structural rules as the PostgreSQL adapter.
- Invalid branch names now return HTTP 400 before installation verification, repository enumeration, branch lookup, or persistence.
- Added HTTP regression coverage for malformed sequences, trailing separators, lone at-sign refs, and ASCII control characters; verifies no provider or application calls occur.
- Why: reject malformed client input at the earliest boundary while retaining the PostgreSQL adapter's independent validation as defense in depth.
- Validation: full GitHub Actions workflow required for this direct `dev` change.


### FND-044 — Revision-fenced Project GitHub configuration updates
- Added a dedicated configuration-update operation across the Projects port, PostgreSQL adapter, application facade, and API route.
- Added authenticated `PATCH /api/v1/organizations/:organizationId/projects/:projectId/github/connection/configuration`. The route loads the current binding, checks Organization ownership and expected sync revision, re-verifies the GitHub App installation, confirms the exact existing repository remains available, and verifies the requested branch with GitHub.
- Persistence cannot change repository or installation identity. It requires Workspace-admin plus Organization Owner/Admin authorization, an active installation, a matching sync revision, and a non-running sync state.
- A successful branch/path change increments the sync revision and clears the previous commit/revision checkpoint, conflict, and error state; the next sync must establish a fresh baseline.
- Added adapter and HTTP tests for successful reconfiguration, provider verification, stale-revision fencing, invalid inputs, and checkpoint invalidation.
- Why: users can correct a branch or Assembly location without disconnecting/recreating the integration. Configuration changes must invalidate stale checkpoints and must never redirect a running sync or silently replace the connected repository.
- Validation: full GitHub Actions workflow required for this direct `dev` change.

- Reconfiguration also pins the newly verified remote branch HEAD as the new sync base. This avoids treating an existing non-empty branch as an empty repository and protects remote content during the first sync after a branch change.


### FND-044 — Initial connection remote baseline
- Corrected the initial Project GitHub connection path to persist the selected branch HEAD verified through the installation-scoped GitHub API.
- Passed the verified SHA through the API route, application facade, Projects port, and PostgreSQL insert. The value is validated as a 40-character commit SHA and stored in `last_synced_commit_sha` at connection time.
- Added adapter and route assertions proving the remote SHA is persisted and passed from provider verification; updated integration documentation.
- Why: the sync-start compare-and-swap requires the expected remote HEAD to equal the persisted checkpoint. Previously a connected repository with existing commits was persisted with a null checkpoint, making the first sync fail its remote-head precondition. The fix records a remote base without falsely marking any Project revision as synchronized.
- Validation: GitHub Actions run #53180864482 was still building the preceding configuration-update change when this fix was prepared; the new push will trigger a combined full workflow.


### FND-044 — Enforce active installation at synchronization boundaries
- Added active Organization installation predicates to the PostgreSQL sync-start and sync-completion compare-and-swap statements.
- Both transitions now require the exact installation associated with the Project binding to remain active. This complements webhook revision fencing: a suspended installation cannot restart a failed binding, and completion cannot be accepted after the installation becomes inactive.
- Extended adapter regression assertions for the active installation and Organization account-type checks; documented the persistence invariant.
- Why: lifecycle state must remain authoritative at every synchronization transition, not only at connection and configuration time. A stale failed binding must not be enough to restart synchronization after suspension.
- Validation: preceding baseline implementation passed GitHub Actions run #53181408083; this change requires its own full workflow.

### FND-045 — Product-led authentication experience
- Replaced the centered, single-column authentication screen with a responsive split composition: a focused sign-in surface on the left and an inset, glass-finished product showcase on the right at desktop widths.
- Built four bespoke animated product scenes grounded in the Clarity product model: visual Assembly composition, permission-aware AI engineering, Organization/Workspace collaboration, and source/deployment operations visibility. Each scene uses its own diagram and visual language rather than generic feature cards.
- Added a two-second cross-fade/slide carousel with direct accessible slide controls and reduced-motion support. The visual panel uses restrained ambient lighting, a fine grid texture, translucent surfaces, and minimal elevation; the page background has layered animated light fields.
- Refined the authentication card with a rounder silhouette, lighter border treatment, no heavy shadow, clearer sign-in hierarchy, and responsive spacing. The existing GitHub OAuth operation remains unchanged.
- Why: authentication is the first product touchpoint. The page should communicate Clarity's actual capabilities and visual quality before sign-in, while retaining the existing authentication contract and remaining usable on narrow screens and reduced-motion settings.
- Validation: implementation committed to `dev`; GitHub Actions full workflow is the authoritative build/typecheck/lint/test validation and is pending for this change.

### FND-046 — Continuous motion and authentication contract regression
- Upgraded the product showcase scenes so all four illustrations have recurring motion while active: Assembly graph flow and node movement, agent activity/pulsing review state and a travelling scan highlight, rotating collaboration topology and floating role nodes, and operations health heartbeat, deployment pulse, and recurring activity indicators.
- Kept the two-second carousel transition and interactive slide controls; the scene-level animation now continues between carousel transitions instead of relying only on entrance animation.
- Restored the explicit supported-provider sentence in the authentication component as visually hidden accessible content. The authentication redesign had removed this text, causing the existing semantic theme contract test to fail even though GitHub OAuth itself remained wired correctly.
- Why: each product scene should visibly communicate a live, working system rather than a static mockup, and existing product/authentication contract tests must remain valid through visual redesigns.
- Validation: the failure in GitHub Actions run `53195788300` was isolated to the missing `GitHub is the currently supported sign-in provider.` contract string; 170 of 171 test files passed and type checking/linting completed successfully. The regression is restored. CI for the follow-up commits is pending.


### FND-047 — Guarded GitHub commit and comparison primitives
- Extended the GitHub App installation provider with commitFiles and compareCommits operations for the remote Project synchronization path.
- Commit creation first reads the selected branch ref and rejects a changed remote head, loads the expected parent's tree, creates validated UTF-8 blobs and a derived tree, creates a commit whose only parent is the expected base, and advances the branch with a non-forced ref update. Concurrent updates are surfaced as GITHUB_REMOTE_HEAD_CHANGED; the provider does not force-push or silently overwrite remote work.
- Comparison returns GitHub's ahead/behind counts and merge-base SHA, plus the count of returned changed-file entries. The documented GitHub response file-list limit is respected; divergence decisions must use ahead/behind and merge-base metadata rather than treating the file count as exhaustive.
- Added provider tests for the complete Git data API call sequence, non-forced ref update, stale-head rejection before blob writes, commit comparison mapping, and unsafe path rejection before token exchange.
- Why: the existing sync state machine already fences local revisions and expected remote heads, but the provider lacked the remote Git operations required to publish or inspect a synchronization result. These primitives close that provider capability gap without introducing an internal retry queue or bypassing the existing revision fencing.
- Validation: GitHub Actions run for the implementation commits is pending; no test-pass claim is made until the workflow completes.


### FND-048 — Final remote-head fence for GitHub commits
- Added a second branch-head read after blob/tree/commit construction and immediately before the non-forced branch reference update. If the branch moved during commit construction, the operation now returns GITHUB_REMOTE_HEAD_CHANGED without attempting to advance it.
- Kept the non-forced ref update as the final GitHub fast-forward safeguard. GitHub's REST reference update does not expose an expected-SHA atomic compare-and-swap, so documentation explicitly records that the second read narrows (but cannot eliminate) the race window.
- Tightened commit payload validation: reject .git path segments, backslashes, NUL bytes, traversal, duplicate paths, and individual UTF-8 file payloads above 5 MB before installation-token exchange.
- Made commitFiles and compareCommits required members of the concrete installation provider contract now that the implementation exists.
- Added tests for remote advancement during object construction, the second read in the successful request sequence, Git metadata path rejection, and oversized payload rejection.
- Why: checking the branch only before constructing Git objects leaves a substantial interval in which another actor can update the remote branch. A second check materially reduces the stale-write window and the final non-forced update still prevents non-fast-forward overwrites.
- Validation: GitHub Actions workflow for the latest commit is pending; no local test execution or CI success is claimed.

### FND-048 — CI type-check correction
- Fixed the implicit-`any` parameter in the GitHub commit path-segment validator by explicitly typing each segment as a string.
- The first full Actions run for the FND-048 implementation reached type checking and stopped on this compiler error; lint, migration, and test steps were consequently skipped. A fresh full workflow is required after this correction.
- Why: the validator must remain strict under the repository's TypeScript no-implicit-any configuration; this is a build-blocking correction, not a behavioral relaxation.
- Validation: correction committed to `dev`; follow-up GitHub Actions validation is pending.

### FND-048 — CI regression corrections
- Corrected the GitHub provider test's JSON fixture to use a valid TypeScript string literal. The previous Actions run passed workspace build, type checking, lint, and migrations, but Vitest could not parse this test file because of an invalid Unicode escape sequence.
- The earlier provider callback implicit-`any` compiler error was also corrected in the preceding commit.
- Validation: awaiting a fresh full GitHub Actions run against the corrected source and fixture.


### AUTH-001 — Refine the authentication experience
- Reworked the sign-in composition around the existing Clarity Make dark theme, shared brand mark, restrained signal accents, and layered surfaces. Removed numbered eyebrow labels and decorative status chips; tightened the copy around workflows, projects, and team collaboration.
- Separated the four product highlight scenes from the carousel controller so each concern remains independently maintainable. Rebuilt the Assembly scene with responsive stacked-to-column nodes to prevent overlap at narrow widths.
- Replaced the rapid automatic carousel with a slower rotation, accessible pause/resume control, manual-selection pause, visible keyboard-focus pause, and reduced-motion-aware scene animation. Disabled pointer-following effects when reduced motion is requested.
- Preserved the existing GitHub OAuth server action and its accessible provider contract.
- Why: authentication is the first product interaction; it must communicate the real product clearly, remain usable across screen sizes, and avoid distracting motion or decorative interface noise.
- Validation: implementation committed to `dev`; GitHub Actions validation is required before claiming build or test success.


### AUTH-001 — Correct CI JSX compilation failure
- Fixed escaped template-literal delimiters and interpolation markers in the authentication showcase controller and scene components. The malformed JSX prevented Next.js from parsing the showcase module, stopping the production build before type checking, lint, migrations, or tests.
- Why: the initial PR build exposed a source-generation escaping defect. Correcting the source syntax restores the intended component expressions without changing the authentication behavior.
- Validation: awaiting a fresh GitHub Actions run; no success claim until the complete workflow finishes.

### Repository-wide implementation quality rule
- Added an explicit rule to AGENTS.md requiring every task to be treated as production-important work, never as a demo by default, and requiring cohesive separation of responsibilities across files and folders rather than monolithic implementation files.
- Why: make delivery quality and maintainable file ownership consistent across all future repository work.


### AUTH-001 — Theme, motion, and interaction corrections
- Replaced raw RGB shadow declarations with shared semantic shadow utilities and converted the authentication showcase surfaces and controls to semantic theme tokens. Removed the forced dark theme from the auth route so the existing system/user theme selection remains effective.
- Separated explicit pause state from keyboard-focus pause, preventing the first click on the pause control from undoing the focus pause. The pause control is omitted after mount when reduced motion is enabled, while manual highlight selection remains available.
- Deferred reduced-motion-dependent glow rendering until after mount to keep server and first-client markup consistent.
- Why: resolve the theme-contract test and the concrete interaction, reduced-motion, and hydration defects identified during PR review.
- Validation: awaiting GitHub Actions for the latest commit; no build/test pass is claimed until the full workflow completes.


### FND-049 — Project workflow version publication to GitHub
- Added an authenticated publication operation that compiles the exact persisted workflow version, starts the existing compare-and-swap sync state transition, verifies the remote branch still matches the recorded baseline, and commits the canonical Assembly artifact to the configured repository path. The synchronization checkpoint uses the Project's persisted `updated_at` revision encoded at PostgreSQL microsecond precision; the Assembly source revision remains the independently selected workflow-version number.
- Remote advancement is recorded as a durable conflict instead of being overwritten, including branch movement detected during the provider's final ref update. Publication completion advances the persisted commit SHA and Project revision checkpoint; provider failures are recorded through the existing failure transition.
- Why: the repository binding and provider commit primitives existed, but there was no end-to-end application path connecting an immutable workflow version to a guarded GitHub publication.
- Validation: added route coverage for successful publication and remote-advance conflict handling. Awaiting GitHub Actions for the implementation commit.


### FND-049 — Project workflow publication through GitHub App

- Added an authenticated Project publication endpoint that compiles a persisted, caller-authorized workflow version, fences the Project and connection revisions, verifies the remote branch baseline, records remote-advance conflicts, commits the Assembly artifact, and advances the durable synchronization checkpoint.
- Kept the workflow-version number distinct from the Project's persisted timestamp revision. Remote branch movement detected during the provider's final commit check is re-read and recorded as a conflict where possible.
- Corrected the publication adapter boundary to serialize the compiled Assembly object as JSON text before passing it to the GitHub provider. The route test now models the compiler's structured artifact instead of an incorrect pre-serialized string.
- Validation follow-up: GitHub Actions type-check on the initial publication implementation exposed this object/string contract mismatch; the correction is awaiting a fresh Actions run. Earlier steps (workspace build and boundary/migration checks) passed on the failing run; lint and tests were skipped after type-check failed.


### FND-050 — Fence GitHub sync transitions against concurrent Project edits

- Added a database-level Project timestamp revision predicate to both synchronization start and completion compare-and-swap updates. The revision is compared at microsecond precision against the persisted workflow row, not merely carried as application metadata.
- A Project edit between the initial read and sync start now prevents the sync transition. An edit during publication prevents the completion checkpoint from claiming the older artifact represents the latest Project revision; the committed SHA remains available in the HTTP response for reconciliation.
- Extended PostgreSQL adapter coverage to assert that the revision fence is part of the guarded SQL update. This closes a concurrency gap that could otherwise mark a stale Assembly artifact as synchronized.


### FND-051 — Release publication lease after checkpoint failure

- When GitHub accepts a commit but the local completion transition fails, the API now attempts to move the still-current synchronization revision to the existing failed state instead of leaving the binding permanently marked as syncing. The committed SHA and reconciliation requirement are returned to the caller; the successful remote commit is never recorded as a synchronized checkpoint by this recovery path.
- Added route coverage for the remote-success/local-checkpoint-failure boundary, including the recovery transition and returned commit identity.
- Why: a successful remote ref update and a PostgreSQL checkpoint are not atomic. Leaving the binding in syncing blocks all subsequent attempts; falsely advancing the checkpoint would be worse. Releasing the lease allows a later attempt to compare the actual remote HEAD against the unchanged baseline and record a conflict for explicit reconciliation.
- Validation: awaiting GitHub Actions for this implementation.


### FND-052 — Store microsecond Project revisions without integer overflow

- Changed the persisted `last_synced_project_revision` and `syncing_project_revision` columns from PostgreSQL 32-bit `integer` to `bigint`, and updated the Drizzle schema to use safe JavaScript-number mode.
- Added migration `0037_project_github_revision_bigint` and its migration journal/snapshot metadata. Existing revision values are widened in place without data loss.
- Updated raw PostgreSQL projections to cast bigint revisions to double precision for the safe-integer decoder; guarded SQL comparisons continue to use exact numeric values.
- Added adapter regression tests covering a microsecond timestamp revision above the 32-bit limit through sync start and completion.
- Why: microsecond Project revisions are approximately 10^15, while PostgreSQL `integer` is limited to 2,147,483,647. Without this correction, valid sync transitions fail with integer overflow despite passing application validation.
- Validation: awaiting GitHub Actions.

### FND-053 — Recover accepted GitHub commits when checkpoint persistence fails
- When GitHub accepts a publication but the local completion checkpoint fails, the API now attempts a revision-fenced transition to the existing failed state, releasing the active sync lease without advancing the successful commit or Project revision checkpoint.
- The response preserves the accepted commit SHA and URL, identifies the checkpoint failure, and explicitly reports whether lease recovery succeeded. A later sync must inspect the remote HEAD against the unchanged baseline and resolve the resulting remote advancement rather than silently treating the artifact as synchronized.
- Added route regression coverage for remote commit acceptance, failed local completion, lease-release invocation, and preservation of the commit identity.
- Why: the remote Git ref update and local database checkpoint are not atomic. This path must expose the irreversible remote result and avoid leaving the binding stuck in `syncing` or falsely claiming synchronization.
- Validation: GitHub Actions required for this direct `dev` change.
