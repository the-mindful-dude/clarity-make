# Engineering Agent Rules

These rules are the repository-wide implementation contract. Follow them for all code, tests, migrations, and documentation changes.

## First read

Before changing the repository, read:

1. `docs/VISION.md`
2. `docs/architecture/TARGET_ARCHITECTURE.md`
3. `.agents/planning/ROADMAP.md`

Use the architecture document as the source of truth for dependency direction. If source code contradicts the target architecture, do not silently expand the contradiction; record the migration boundary and implement the smallest safe step.

## Product and runtime boundary

- Clarity is a visual studio and control plane around Neuron.
- Neuron is the sole Assembly compiler and workflow execution runtime.
- Do not implement, extend, or optimize the legacy Clarity Runtime or node executor as a parallel product runtime.
- Do not implement nested Assembly/subassembly composition, flattening, expansion, or emulation until Neuron provides native nested-Assembly support.
- Keep Neuron access behind a typed core port and adapter. Use only documented/public Neuron contracts.
- The initial hosting model is a Clarity-operated shared managed Neuron service behind an authenticated gateway; do not provision one VM/VPS per project. A single runtime process is multi-project only after tenant-isolation, concurrent-execution and restart-persistence tests pass. Otherwise isolate runtime instances behind the shared control plane. Use documented PostgreSQL-backed storage for durable state; never rely on ephemeral local disk.
- Eve is the selected agent orchestration framework and must remain behind the core `AgentService` port and a server-only adapter. Eve SDK types must not leak into domain modules, application contracts, or the web app. The agent coordinates project work; Neuron executes user Assemblies.

## Repository boundaries

### Product modules

- New product/domain logic belongs in `modules/<domain>/`, not in `apps/web`, `apps/api`, or `packages/`.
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
- Record owner-only operations, organization administration, workspace administration, invitation behavior, and role inheritance in the authorization implementation contract.

## UI, design system, and theme

### Visual continuity is a repository-wide invariant

- Preserve the current Clarity platform UI design and theme. The existing visual language, page layouts, navigation, component appearance, typography, spacing, color palette, theme tokens and values, radii, borders, shadows, gradients, and interactive-state styling must remain consistent.
- Do not redesign, restyle, modernize, re-theme, recolor, rearrange, or otherwise change the existing UI as part of API, architecture, foundation, runtime, domain, infrastructure, maintenance, or bug-fix work.
- Do not modify theme configuration, CSS variables, global stylesheets, Tailwind theme configuration, shared visual tokens, or UI component styling unless the user explicitly requests a scoped visual change.
- When a new capability requires UI integration, use the existing components, design language, and semantic tokens. New functionality must blend into the current platform without introducing a new design system or changing unrelated screens.
- Treat a UI/theme change as out of scope by default. An explicit user request is required before changing existing visual design. Do not interpret routine product or architecture requests as permission to redesign.
- For non-UI work, leave frontend presentation and theme files untouched. Prefer changes to modules, API contracts, server composition, tests, and documentation.
- If a user explicitly authorizes a visual change in a future task, keep it narrowly scoped, preserve all unrelated screens and flows, support both light and dark themes, and verify both themes visually.

### Existing design-system requirements

- Follow the existing Clarity visual language and semantic tokens. Do not introduce a new palette, typography system, spacing scale, or component style without an explicit architecture/design decision.
- Every new or modified UI element must support both light and dark themes, including menus, hovers, pressed/selected states, focus rings, dropdowns, inputs, dialogs, sheets, panels, cards, charts, and empty/loading/error states.
- Use semantic tokens (`background`, `foreground`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `border`, `input`, `ring`, `success`, `warning`, `destructive`, `signal`) rather than raw colors or palette-specific Tailwind classes.
- Do not use blue or other saturated colors for routine interactive states. Use semantic `accent`/`primary` styles; decorative gradients may use brand accents when they do not redefine interaction semantics.
- Do not hardcode dark-only or light-only surface colors in reusable components.
- Maintain readable contrast, visible keyboard focus, responsive layouts, and reduced-motion support.
- Check each changed UI in both themes. A compile/test pass is not visual theme verification.

## Engineering standards

- Inspect ownership and dependency relationships before editing. Work incrementally and avoid broad blind replacements.
- Validate all external input at the boundary. Enforce authorization server-side and derive tenant identity from trusted auth context.
- Keep database operations behind core adapters/repositories and use transactions for ownership-sensitive multi-row changes.
- Use stable, structured errors. Do not swallow unexpected errors or leak secrets in logs/responses.
- Prefer explicit types and runtime schemas at public boundaries. Do not add `any`, `@ts-ignore`, or `ignoreBuildErrors` to suppress real issues.
- Add regression tests for defects. Add negative tests for authorization and dependency boundaries.
- Keep tests deterministic; isolate external providers behind fakes or contract-test servers.
- Update documentation only where it is the authoritative place for the changed contract. Avoid duplicate architecture descriptions.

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

## 12. Agent operating model and `.agents/` context

The repository follows the shared agent workflow and specialist boundaries below. These rules are part of this repository's engineering contract and apply to every agent or automation working here.

### Evidence and truthfulness

- Treat repository files, Git history, command output, connector responses, and external documentation as evidence; never invent missing facts.
- Inspect relevant source before making implementation claims. Use real `path:line` references where practical.
- Distinguish observed facts, inferences, assumptions, and recommendations.
- Never fabricate paths, line numbers, commands, tool results, test results, or completed work.
- Report a check as passing only after it has actually run and its result was observed.
- If evidence is unavailable, state the limitation explicitly.

### Coordinator and specialist responsibilities

- The coordinator owns task decomposition, dependency ordering, path ownership, integration, verification, and reporting. It orchestrates work rather than becoming a second implementation agent.
- Use a read-only explorer for repository discovery; use the architect for structural decisions; use the coder for implementation; use the bugfixer for reproduction-first defect repair; use the documenter for documentation; use the reviewer for independent review; use security, foundation, performance, or UI specialists when the risk warrants them.
- Give every delegated task a bounded scope, exact writable paths, dependencies, acceptance criteria, and verification requirements.
- Maintain one mutating owner per path. Parallel implementation is allowed only for independent tasks with disjoint write scopes.
- Specialists must not spawn further agents. The coordinator integrates their work and verifies the actual diff and command results.
- The coordinator may edit only `.agents/**` when operating under the coordinator permission profile. Documentation and source changes must be delegated to the specialist whose permission profile allows those paths. A user-approved, task-specific exception may override that restriction only for the explicitly named paths; it does not change the default rule.
- The coder implements only its assigned scope, adds focused tests, and does not commit or push. The architect, reviewer, and security specialist are read-only except for explicitly authorized architecture decision records under `.agents/decisions/**`. The documenter edits documentation only and does not edit source, tests, manifests, or runtime configuration.

### Task state and handoffs under `.agents/`

- Keep durable agent working context under `.agents/`; do not place transient agent state in product documentation folders.
- Use `.agents/ledger.yaml` as the concise source of truth for multi-step task state. Record task ID, objective, owner, write scope, dependencies, acceptance checks, status, evidence, and handoff path.
- Create `.agents/ownership.yaml` only when concurrent agents have distinct write scopes that need explicit coordination.
- Use `.agents/handoffs/<task-id>.md` when work spans sessions or may be interrupted. Record the objective, branch and base commit, completed work, changed paths, verification outcomes, remaining work, blockers, active ownership, and next action. Do not duplicate the full conversation.
- Store repository observations and baseline inventories in `.agents/context/`. These are working context, not canonical architecture decisions. Keep product vision and target architecture in `docs/`.
- Store architecture decision records in `.agents/decisions/` only when a decision changes a boundary, public contract, persistence model, concurrency model, or major structure.
- Keep `.agents/` artifacts concise, factual, and current. Do not create ledgers, ownership files, handoffs, or decision records for trivial work.

### Execution, permissions, and safety

- Use the smallest workflow that fits the task's scope and risk. Delegate or request independent review when it materially improves correctness; do not create unnecessary process for isolated changes.
- Never bypass a permission denial or perform an equivalent restricted action through another tool.
- Never read, print, copy, or edit real environment files, private keys, or credential files. Never include secret values in reports, logs, tests, or commits.
- Hard resets, force pushes, recursive deletion, and destructive cleanup are prohibited; do not use them to resolve ordinary integration problems.
- Do not push unless the user explicitly requests a push for the current task. Do not merge a pull request unless explicitly requested.
- Commit only completed, reviewed work when requested. Verify the resulting commit and branch state.

### Completion and reporting

- A task is complete only when its acceptance criteria are met, required checks have actually run, review findings are resolved or explicitly recorded, and the final diff is understood.
- If a required check cannot run, record it as not run with the reason. Do not substitute a static inspection for an executed test.
- Report changed paths, verification commands and exact outcomes, review findings, residual risks, blockers, and the next safe action.
- Do not silently expand scope to fix unrelated pre-existing issues.
