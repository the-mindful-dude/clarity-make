# Engineering Agent Rules

These rules are the repository-wide implementation contract. Follow them for all code, tests, migrations, and documentation changes.

## First read

Before changing the repository, read:

1. `docs/VISION.md
2. `docs/architecture/TARGET_ARCHITECTURE.md
3. `todos/TODO.md

Use the architecture document as the source of truth for dependency direction. If source code contradicts the target architecture, do not silently expand the contradiction; record the migration boundary and implement the smallest safe step.

## Product and runtime boundary

- Clarity is a visual studio and control plane around Neuron.
- Neuron is the sole Assembly compiler and workflow execution runtime.
- Do not implement, extend, or optimize the legacy Clarity Runtime or node executor as a parallel product runtime.
- Keep Neuron access behind a typed core port and adapter. Use only documented/public Neuron contracts.
- Keep Eve (or any other agent framework) behind an AgentService port. The agent coordinates project work; Neuron executes user Assemblies.

## Repository boundaries

### Product modules

- New product/domain logic belongs in `modules/<domain>/, not in `apps/web, `apps/api, or `packages/.
- Use `modules/core for shared contracts, ports, events, registration primitives, and replaceable workspace-package adapters.
- A domain module must not import another domain module. Communicate through core contracts, ports, and events.
- A domain module must not import workspace packages directly. Only core adapter entry points may do so.
- Packages must never import modules.
- The only composition exception is `modules/application, which wires module registration contracts and exposes stable web/API application facades. It must not become a domain-logic dumping ground.

### Frontend

- `apps/web is a presentation and route shell.
- Feature behavior, domain data access, query keys, mutation logic, and domain state must come from `modules/application/web.
- Do not import domain modules, workspace packages, database code, or API client packages directly from the web app.
- Each domain module owns its relevant TanStack Query definitions and local state. Do not create a global store that owns another module's domain state.
- React/Next.js, approved presentation dependencies, icons, and static assets remain presentation dependencies; they are not a route around the module boundary.

### API

- `apps/api is an HTTP transport shell.
- It may own server bootstrap, route wiring, middleware, transport parsing/validation, and response mapping.
- All business operations go through `modules/application/api.
- Do not place domain use cases, database access, provider coordination, or persistence orchestration in route handlers/controllers.
- Do not import workspace packages directly from `apps/api.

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

## UI, design system, and theme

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
