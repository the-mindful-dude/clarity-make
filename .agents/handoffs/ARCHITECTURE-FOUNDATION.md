# Architecture foundation handoff

## Objective

Establish production module packages, domain-neutral contracts, replaceable foundational infrastructure adapters, deterministic module/package boundary checks, and a private engineering roadmap.

## Branch and starting point

- Branch: feat/clarity-foundation-modules-neuron
- Starting commit: 251f06b131633370693662f5fc9b0f0e4f42dff2
- User explicitly authorized source edits and commit/push for this implementation.

## Implemented

- Added the `modules/*` workspace and explicit ESM/type export maps for `@repo/core`, `@repo/projects`, and `@repo/application`. Each module has a README and browser-safe `./client` plus server-side `./server` entry points.
- Added TypeScript composite projects and dependency references for core, projects, and application composition.
- Added core Result, branded identifier, request metadata, trusted actor/authorization context, access-decision, typed port registry, typed event-bus, and module-registration contracts.
- Added project-domain creation/revision invariants, stable error codes, optimistic revision checks, and public module registration.
- Added generic application composition with module identity/version validation and typed port resolution.
- Added module tests demonstrating independent modules exchanging a versioned event through core contracts.
- Added a deterministic boundary checker for source imports and package manifests. It rejects sibling-module imports, private paths, cross-package relative imports, package-to-module dependencies/imports, workspace-package imports outside core adapters in the module layer, server imports from client entry points, and dependency cycles.
- Added negative tests for each enforced module/package rule, including the client entry file and manifest-level dependencies.
- Renamed the public contract fixture and removed its task-specific names. The task-specific root package script remains removed; CI invokes fixture typecheck and Vitest directly.
- Moved the engineering roadmap into `.agents/` and kept temporary task tracking out of public product documentation.
- Configured CI to run on pushes to all branches, retaining pull-request checks against `main`.

## Verification status

- Latest implementation head: `efb7ff42ca033b2ba5a97c3d6392eb378946e6e4`.
- CI run [47805933199](https://github.com/the-mindful-dude/clarity-make/actions/runs/47805933199) passed the initial strengthened module/package checks.
- CI run [47807515365](https://github.com/the-mindful-dude/clarity-make/actions/runs/47807515365) passed the final generic workspace-package manifest/source checks, public module contracts, workspace build, typecheck, lint, and tests.
- CI run [47805148701](https://github.com/the-mindful-dude/clarity-make/actions/runs/47805148701) passed after the server realtime adapter was added.
- CI run [47804524168](https://github.com/the-mindful-dude/clarity-make/actions/runs/47804524168) passed after the HTTP transport implementation and TypeScript correction.
- No UI source files or UI layout were changed.
- `agent-workspace` was not accessed or modified.

## Core adapters

- `AccessTokenAuthenticator` verifies Supabase bearer tokens remotely and returns only the verified subject; it does not construct tenant or permission context.
- `ApiTransport` and the Fetch adapter centralize safe relative URL construction, bearer-token placement, response decoding, and stable transport errors.
- `RealtimeTransport` and its Supabase-compatible adapter centralize broadcast publishing and stable failure mapping. `RealtimeSubscriber` and its browser adapter expose broadcast and database-change subscriptions through a vendor-neutral contract. The server entry exposes a publisher bound to the configured Supabase API client.
- The core ports do not expose Supabase SDK types.
- A separate `packages/api-client` package was not created because the core `ApiTransport` provides the required stable injectable transport contract.

## Sequencing decisions and remaining work

1. **Persistence adapter:** deliberately deferred to FND-031. The current database schema is user-owned and has no organization/workspace membership model. `workflow_versions.version_number` stores history but has no unique workflow/version constraint or atomic expected-revision update. See `.agents/context/PERSISTENCE-ADAPTER-GATE.md`. Do not map user IDs to tenant IDs or fake revision concurrency.
2. **Application facades:** establish `modules/application/web` and `modules/application/api`, then migrate the web/API shells. Strict app-shell import enforcement is tracked under FND-051, after those facades exist; it is not a prerequisite for the module/package boundary checks completed here.
3. **Domain extraction:** proceed in isolated vertical slices after the facades and ownership model are in place.
4. **Neuron, Eve, GitHub, and deployment adapters:** implement in their corresponding later integration tasks against supported vendor contracts.

The roadmap now separates foundational module/package enforcement from app-shell migration, removing the prior dependency cycle where Phase 2 needed FND-013 complete while the final app-shell portion of FND-013 itself depended on Phase 2.

## Web application facade progress

- Added `@repo/application/web` with typed project, workflow, workspace, execution, secret, and workflow-template operations over the core HTTP transport.
- Added stable query keys, framework-neutral query descriptors, and an in-process event bus. The in-process bus is not a durable or cross-tab realtime transport.
- Migrated workflow/workspace/dashboard/vault providers, workflow/template dialogs, editor duplication, and editor command adapters away from `@neuron/client`.
- Removed `@neuron/client` from the web app manifest and lockfile.
- CI run [47810754946](https://github.com/the-mindful-dude/clarity-make/actions/runs/47810754946) passed the initial provider migration.
- CI run [47812857051](https://github.com/the-mindful-dude/clarity-make/actions/runs/47812857051) passed the full workflow after migrating the remaining editor API call sites, removing the web app's direct `@neuron/client` dependency, and updating regression tests to mock the application facade.

## Authentication/session ownership progress

- Added `createAuthenticationSessionController` under `modules/authentication`. It owns immutable session snapshots, initial session loading, auth-event subscription, stale-read protection, cleanup, and normalized sign-in/sign-out transitions.
- Migrated `apps/web/providers/AuthProvider.tsx` to `useSyncExternalStore`; the provider now adapts module state to React context and retains only host navigation behavior.
- The web facade exposes the session controller, realtime broadcast/database-change subscriptions, and normalized auth types. Workflow bootstrap and the legacy realtime hook now subscribe through the facade; no web shell imports a Supabase client factory. The web shell uses `@repo/application/web` for browser operations and `@repo/application/server` only from server-side auth helpers.
- Supabase SDK imports remain inside core adapters. Workflow broadcast publishing is owned by `@repo/application/server` and consumes the core server transport; `@neuron/db` remains independent of core and auth SDKs. Application shells, data packages, and domain modules do not import `@neuron/auth` directly.
- API tests now stub `supabaseTokenAuthenticator` at the core server boundary rather than mocking the vendor SDK. Supabase API-client initialization is deferred until an actual server verification or broadcast operation.
- Added lifecycle tests for initial reads, event-vs-read races, cleanup, and sign-in/sign-out failures.
- FND-021 now defines a server-only authorization-context resolver that accepts a verified principal and an injected trusted membership reader. Core carries opaque resource membership facts; organization/workspace modules retain role semantics. Supabase role and app/user metadata are not returned as authorization claims.
- The resolver rejects mismatched actors, duplicate memberships, malformed roles/status and invalid parent references; source failures fail closed. An authenticated actor with no memberships receives an empty context.
- No database membership reader or tenant migration is implemented. FND-031 remains the gate for trusted persistence and request-time database resolution.

## Organization and workspace domain progress

- Added `@repo/organization` and `@repo/workspace` as independent modules with public root/client/server exports, READMEs, domain contracts, registration ports, and focused tests.
- Defined the initial role/action matrix and invitation behavior in `docs/architecture/TARGET_ARCHITECTURE.md`.
- Application composition registers the two modules through their public contracts in the generic composition tests and production web application; neither domain imports its sibling.
- Project access requires active organization and workspace membership. Organization roles never bypass workspace membership; workspace role changes affect every project in that workspace.
- No persistence migration was added. Tenant-scoped persistence remains gated by FND-031.
- The branch's execution persistence/realtime boundary remains `@neuron/db` plus the API `executionRepository` adapter. Realtime tests now mock the core transport rather than a removed database module.

## Next safe action

FND-021 is complete and verified by CI run [47834325634](https://github.com/the-mindful-dude/clarity-make/actions/runs/47834325634). Proceed to FND-023, whose dependencies are satisfied. Keep tenant-scoped persistence behind FND-031 and the API application facade behind its listed domain prerequisites. Keep UI layout unchanged; domain query/state extraction remains under FND-050/FND-051.
