# Engineering Agent Rules

These rules are the repository-wide implementation contract. Follow them for all code, tests, migrations, and documentation changes.

## First read

Before changing the repository, read:

1. `docs/VISION.md`
2. `docs/architecture/TARGET_ARCHITECTURE.md`
3. `todos/TODO.md`

Use the architecture document as the source of truth for dependency direction. If source code contradicts the target architecture, do not silently expand the contradiction; record the migration boundary and implement the smallest safe step.

## Product and runtime boundary

- Clarity is a visual studio and control plane around Neuron.
- Neuron is the software-composition framework, sole Assembly compiler, and project execution runtime. Its canonical upstream repository is https://github.com/xiron-runtime/xiron; use that repository for current public contracts and implementation status.
- Do not implement, extend, or optimize the legacy Clarity Runtime or node executor as a parallel product runtime.
- Do not implement nested Assembly/subassembly composition, flattening, expansion, or emulation until Neuron provides native nested-Assembly support.
- Keep Neuron access behind a typed core port and adapter. Use only documented/public Neuron contracts.
- The initial hosting model is a Clarity-operated shared managed Neuron service behind an authenticated gateway; do not provision one VM/VPS per project. A single runtime process is multi-project only after tenant-isolation, concurrent-execution and restart-persistence tests pass. Otherwise isolate runtime instances behind the shared control plane. Select only a storage provider documented by the pinned Neuron revision. PostgreSQL parity is not assumed until integration, backup/restore and restart behavior are verified; never rely on ephemeral local disk for durable state.
- Eve is the selected agent orchestration framework and must remain behind the core `AgentService` port and a server-only adapter. Eve SDK types must not leak into domain modules, application contracts, or the web app. The agent coordinates project work; Neuron executes user Assemblies.

## Repository boundaries

### Product modules

- New product/domain logic belongs in `modules/<domain>/`, not in `apps/web`, `apps/api`, or `packages/`.
- Name new module packages `@repo/<module>`; do not introduce `@clarity/*` package names.
- Every module package must expose explicit `./server` and `./client` entry points; keep server-only implementation out of client exports.
- Use `modules/core` for shared contracts, ports, events, registration primitives, and replaceable workspace-package adapters.
- A domain module must not import another domain module. Communicate through core contracts, ports, and events.
- Each domain module exposes a deliberate public registration contract. `modules/application` imports those registrations and wires them through the generic registry/port/event contracts in `modules/core`.
- A domain module must not import workspace packages directly. Only core adapter entry points may do so.
- Packages must never import modules.
- The only composition exception is `modules/application`, which wires public module registrations through the generic registration and port contracts in `modules/core` and exposes stable web/API application facades. It must not become a domain-logic dumping ground.

### Frontend

- `apps/web` is a presentation and route shell.
- Its sole Clarity-owned workspace dependency is `modules/application/web`. Feature behavior, domain data access, query keys, mutation logic, and domain state must come from that facade.
- Do not import domain modules, `modules/core`, or any workspace package directly from the web app, including `packages/ui` and `packages/api-client`.
- Local app files may import other local app files. Next.js/React and required framework/runtime imports remain host-level dependencies only; they must not provide a path to Clarity domain logic or infrastructure.
- No UI package exception is permitted under the current strict boundary.
- Each domain module owns its relevant TanStack Query definitions and local state. Do not create a global store that owns another module's domain state.
- React/Next.js and required framework/runtime imports remain host-level dependencies. Keep reusable UI components local to `apps/web`; do not import a workspace UI package or another domain module.

### API

- `apps/api` is an HTTP transport shell.
- It may own server bootstrap, route wiring, middleware, transport parsing/validation, and response mapping.
- All business operations go through `modules/application/api`.
- Do not place domain use cases, database access, provider coordination, or persistence orchestration in route handlers/controllers.
- Do not import workspace packages directly from `apps/api`.

### Core and adapters

- Core contracts must be domain-neutral. Keep domain policy in its owning module.
- Wrap vendor/workspace package APIs behind typed ports. Do not leak vendor types into domain public APIs.
- Keep browser-safe and server-only adapters separate, and test that server-only code cannot enter browser bundles.
- Avoid broad re-export barrels that expose implementation details.

## State, queries, and events

- Each module owns its state and, where needed, its TanStack Query keys, options, hooks, mutation behavior, and invalidation.
- Cross-module events are typed and versioned. Never communicate through undocumented global mutable state or arbitrary string payloads.
- Persisted events need stable IDs/cursors and explicit replay/idempotency semantics.
- Agent session events, project change events, and Neuron execution events are distinct streams.
- Guard concurrent project edits with revision checks. Do not overwrite a newer revision with an agent or user patch based on stale state.

## Authorization and ownership

- Organization roles are Owner, Admin, and Member.
- Workspace roles are Admin, Editor, and Viewer.
- Projects inherit access from their containing workspace. Do not introduce project-specific roles, ACLs, or membership overrides in the initial model.
- Organization membership alone does not silently grant access to every workspace or project. Enforce the role-to-action matrix server-side and fail closed where the matrix is not yet defined.
- Record owner-only operations, organization administration, workspace administration, invitation behavior, and role inheritance in the FND-022 implementation contract.

## UI, design system, and theme

- Follow the existing Clarity visual language and semantic tokens. Do not introduce a new palette, typography system, spacing scale, or component style without an explicit architecture/design decision.
- Every new or modified UI element must support both light and dark themes, including menus, hovers, pressed/selected states, focus rings, dropdowns, inputs, dialogs, sheets, panels, cards, charts, and empty/loading/error states.
- Use semantic tokens (`background`, `foreground`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `border`, `input`, `ring`, `success`, `warning`, `destructive`, `signal`) rather than raw colors or palette-specific Tailwind classes.
- Do not use blue or other saturated colors for routine interactive states. Use semantic `accent`/`primary` styles; decorative gradients may use brand accents when they do not redefine interaction semantics.
- Do not hardcode dark-only or light-only surface colors in reusable components.
- Maintain readable contrast, visible keyboard focus, responsive layouts, and reduced-motion support.
- Check each changed UI in both themes. A compile/test pass is not visual theme verification.
- Architecture and foundation work must not change existing UI styling, theme tokens, component styling, spacing, or layout unless the task explicitly requests a visual change.

## Branch and delivery policy

- Use the single long-lived `dev` branch for all agent implementation work, commits, and pushes. Treat `main` as the integration/release branch; do not push routine implementation work directly to `main`.
- Never create, recreate, or use additional branches for implementation. Continue all work directly on the existing `dev` branch, regardless of task size.
- Commit and push completed implementation work directly to `dev`; do not leave completed work only in a local or sandbox workspace.
- Do not create a pull request unless the repository owner explicitly requests one. When explicitly requested, create the pull request from `dev` into `main` (base: `main`, compare/head: `dev`); never create a task branch as an intermediate source.
- Do not merge changes unless the repository owner explicitly requests that action.

## Engineering standards

- Inspect ownership and dependency relationships before editing. Work incrementally and avoid broad blind replacements.
- Validate all external input at the boundary. Enforce authorization server-side and derive tenant identity from trusted auth context.
- Keep database operations behind core adapters/repositories and use transactions for ownership-sensitive multi-row changes.
- Use stable, structured errors. Do not swallow unexpected errors or leak secrets in logs/responses.
- Prefer explicit types and runtime schemas at public boundaries. Do not add `any`, `@ts-ignore`, or `ignoreBuildErrors` to suppress real issues.
- Add regression tests for defects. Add negative tests for authorization and dependency boundaries.
- Keep tests deterministic; isolate external providers behind fakes or contract-test servers.
- Update documentation only where it is the authoritative place for the changed contract. Avoid duplicate architecture descriptions.

## Task importance and implementation structure

- Treat every task as important production work, regardless of size, apparent simplicity, or whether it is described as exploratory. Never treat a task or deliverable as a demo, joke, disposable prototype, or placeholder unless the repository owner explicitly requests a prototype.
- Understand the requested outcome, inspect the existing product and architecture, and implement the complete relevant behavior to the agreed scope. Do not substitute superficial UI, placeholder logic, or tests-only changes for the requested implementation.
- Separate responsibilities into cohesive files and folders. Keep presentation, domain/application logic, adapters, schemas, and tests in their appropriate locations; do not put unrelated responsibilities or an entire feature into one oversized file.
- Prefer small, focused modules with explicit contracts and imports. Extract shared behavior when it has a clear owner; avoid both monolithic files and unnecessary fragmentation.
- Validate the finished implementation with the repository's relevant build, type-check, lint, boundary, migration, and test workflows. Resolve CI failures caused by the change before considering the work complete.

## Parallel implementation

- Split work by module and assign explicit path ownership.
- Multiple agents may work concurrently only when their write sets do not overlap.
- Shared contracts, core adapters, workspace manifests, schema barrels, root config, and database migrations require one coordinating owner.
- Agree on contract fixtures before independent modules integrate.
- Application composition and boundary checks are integration-owned areas.
- Every implementation returns changed paths, tests/checks run, results, assumptions, and unresolved risks.

## Completion criteria

A task is complete only when:
- Its acceptance criteria are met.
- Relevant tests and boundary checks pass.
- Applicable dark/light visual checks are recorded.
- Documentation is updated where the public contract changed.
- No unrelated files or stale tasks are carried into this change.

Do not push unrelated work, merge a PR, or claim a validation that has not actually run.

## Required boundary verification

After changing workspace manifests, module imports, public exports, or client/server entry points, run both checks:

- `pnpm check-boundaries` validates module identity, README/export requirements, declared dependency directions, application facade restrictions, and its negative import fixtures.
- `node scripts/check-module-graphs.mjs` resolves statically declared TypeScript/JavaScript imports across workspace package roots, rejects cross-package relative source imports, checks module package/file dependency cycles, and follows module `src/client.ts` entry points for server-only workspace dependencies.

Treat these as static dependency checks, not proof that every generated application bundle is safe. Keep generated-bundle and framework-bundler verification as separate validation work; do not claim it is complete unless the relevant client bundles have actually been inspected or tested.
