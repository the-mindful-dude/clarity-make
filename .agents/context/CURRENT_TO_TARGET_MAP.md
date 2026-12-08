# Current-to-target migration map

> Agent working context. The canonical product direction and target contracts remain in `docs/VISION.md` and `docs/architecture/TARGET_ARCHITECTURE.md`; this inventory records observed baseline ownership and migration status.

**Baseline:** `feat/clarity-foundation-modules-neuron` at `589a112ba899c8179fba414217d2fc4c16c4696a` (6 December 2026)  
**Purpose:** Record current ownership and dependencies before extracting the target Clarity modules.  
**Status:** Initial static inventory complete. This is a migration map, not a claim that target boundaries are already implemented.

## 1. Repository snapshot

The baseline is a pnpm/Turborepo workspace. `pnpm-workspace.yaml` includes `apps/*`, `packages/*`, `packages/sdk/*`, and `tooling/*`.

| Area | Observed contents | Target |
|---|---|---|
| `apps/web/` | Next.js route/presentation shell, 304 files in the baseline tree | Keep as UI shell; consume product behavior through `modules/application/web` |
| `apps/api/` | Express HTTP server, 73 files in the baseline tree | Keep as transport shell; call `modules/application/api` |
| `packages/auth/` | Supabase browser/server/API clients | Core authentication adapter |
| `packages/client/` | Browser-facing workflow, workspace, execution, secret and template HTTP clients | Core HTTP/API-client adapter behind application facades |
| `packages/db/` | Drizzle database client, schemas, migrations, repositories and services | Core persistence adapter; domain contracts remain in owning modules |
| `packages/nodes/`, `packages/sdk/*` | Legacy node definitions, registry, schemas and node execution implementations | Temporary migration source; map reusable typed operations to Capabilities, not to a parallel Clarity runtime |
| `packages/runtime/` | Legacy workflow graph execution engine, scheduler/concurrency and event dispatch | Retire from active project execution after Neuron parity and migration checks |
| `packages/shared/` | Workflow/node domain types, configuration schemas, ports, validation, HTTP helpers, logging and utilities | Split domain contracts into owning modules; keep only genuinely low-level shared primitives and core contracts |
| `packages/ui/` | Reusable UI package | Not directly importable by `apps/web` under the approved strict boundary; localize needed components or remove the dependency |
| `scripts/check-module-boundaries.sh` | Existing legacy boundary checks | Extend into the deterministic target-boundary checker in FND-013 |
| `modules/` | Not present in the baseline tree | Create incrementally through FND-010 onward |

The root workspace is named `clarity-make`, and the internal workspace package namespace has been migrated to the standardized `@repo/*` namespace across package identities, source imports, tests, TypeScript/build configuration, documentation, and the pnpm lockfile. The migration audit found no remaining former-scope package references and no duplicate workspace package identities. The legacy package directories under `packages/` remain transitional implementation packages; their names do not mean that `packages/runtime` is the separately maintained Neuron runtime selected by the product architecture. `packages/runtime` contains the legacy Clarity workflow/node execution implementation. Neuron is the external runtime integrated through its supported public contracts.

## 2. Current capability-to-target ownership

| Current capability | Current implementation anchors | Target owner | Migration notes |
|---|---|---|---|
| Authentication and session | `apps/web/providers/AuthProvider.tsx`, `apps/web/hooks/useAuth.tsx`, `apps/web/lib/supabase/*`, `apps/api/src/middleware/supabaseAuth.ts`, `apps/api/src/services/supabase/supabase.services.ts`, `packages/auth/` | `modules/authentication`; Supabase integration in a server/browser-separated core adapter | Move session lifecycle, actor context and auth use cases behind a stable port. Keep framework redirect/route guards in app shells. |
| Organization and membership | No organization or organization-membership schema/module is present in the baseline. Auth schema exposes the Supabase `auth.users` reference. | `modules/organization` | This is new domain work, not an extraction. Define organization ownership, invitations, Owner/Admin/Member actions and membership migration before enforcing tenancy. |
| Workspace access | `apps/web/providers/WorkspaceProvider.tsx`, `apps/web/hooks/workspace/useWorkspace.tsx`, `apps/api/src/routes/workspace.route.ts`, `apps/api/src/controllers/workspace.controller.ts`, `packages/db/src/schemas/workspaceSchema.ts`, `packages/db/src/repository/workspace.repository.ts` | `modules/workspace` | Replace user-owned workspace assumptions with workspace membership and the agreed Admin/Editor/Viewer model. Do not add project-level overrides. |
| Project metadata and lifecycle | Workflow collection/context in `apps/web/providers/WorkflowProvider.tsx` and `apps/web/hooks/workflow/*`; workflow routes/controllers; `packages/db/src/schemas/workflowSchema.ts` and `packages/db/src/repository/workflow.repository.ts` | `modules/projects` | The current “workflow” record is the closest existing Project container. Rename only through an explicit data/API migration; keep project metadata and revisions distinct from executable Assembly content. |
| Assembly authoring and editor state | `apps/web/components/workflow/editor/**`, `apps/web/constants/editor-*.ts`, `apps/web/stores/workflow/graphStore.ts`, `transitions/graph.ts`, graph save/load endpoints, `workflowNodes.ts`, `workflowEdges.ts`, `globalVariablesSchema.ts` | `modules/assemblies` for draft semantics and Assembly revisions; app shell for presentation-only editor state | Split executable Assembly source from editor layout. The current node schema includes `positionX`/`positionY`, so layout and executable data are not yet fully separated. Preserve the editor experience while changing ownership; do not change styling or layout as part of this migration. |
| Capability definitions and node catalogue | `apps/web/constants/nodeTemplate.ts`, `apps/web/registry/nodeRegistry.ts`, `apps/web/lib/nodeCatalog/**`, `packages/nodes/**`, `packages/sdk/node-*/**` | `modules/capabilities` for typed contracts; `modules/catalog` for discovery, trust and publishing metadata | Separate a visual Capability catalogue entry from the package/runtime that implements it. Existing node SDKs are migration inputs, not the target Capability Runtime contract. |
| Agent orchestration | `ai` / `@ai-sdk/google` dependencies in the app manifests and the legacy `packages/sdk/node-llm/` | `modules/agent`; framework adapter behind core `AgentService` | The baseline has no dedicated Eve adapter or `AgentService` implementation. Do not treat the legacy LLM node as the product engineering agent. Keep agent tools server-only and permission-checked. |
| GitHub project source control | No product GitHub integration is present in the baseline tree; the only GitHub-named path is CI workflow configuration under `.github/workflows/`. | `modules/github` and `modules/integrations` | This is new integration work. Define one Project-to-repository identity, installation/credential ownership, sync state, and conflict handling in FND-044. |
| Secrets and provider connections | `apps/web/providers/VaultProvider.tsx`, `apps/web/hooks/useVault.tsx`, `apps/api/src/routes/vault.route.ts`, `apps/api/src/controllers/vault.controllers.ts`, `packages/db/src/schemas/vaultSecrets.ts`, `packages/db/src/repository/vault.repository.ts`, server-side encryption helpers | `modules/integrations` plus core secret-store/credential adapters | Keep plaintext secrets out of browser configuration, Assembly source, Git and agent context. Define organization/workspace/project scoping before changing persistence. |
| Deployments | `apps/api/src/routes/deployment.route.ts`, deployment routes nested in `workflow.routes.ts`, `deploy.workflow.controller.ts`, `deployedWorkflows.ts`, `deployed.workflow.repository.ts` | `modules/deployments` | Existing deployment is primarily a saved deployed-workflow snapshot, not yet a provider-neutral target/release model. Introduce typed target and immutable artifact references through the agreed ports. |
| Execution and observability | `apps/api/src/controllers/execution*.ts`, `apps/api/src/application/*execution*.ts`, `apps/api/src/adapters/WorkflowRealtimeEventSink.ts`, execution projectors, execution/log schemas and repositories; `apps/web/stores/workflow/runtimeStore.ts`, dashboard and execution panels | `modules/observability` for execution projections/events; Neuron port and adapter in core | Neuron owns execution. Clarity stores/queries authorized project execution metadata and renders events/results; it must not keep the legacy graph runner as an alternative runtime. |
| Workflow templates | `apps/api/src/controllers/workflow-template.controller.ts`, template routes, template schema and repository functions in `packages/db/src/repository/workflow.repository.ts` | `modules/assemblies` for Assembly snapshots/templates; `modules/catalog` only for published/discoverable catalogue entries | Clarify the lifecycle difference between a project-local template and a published reusable Capability. Do not turn templates into nested Assemblies. |
| Real-time transport | `apps/web/hooks/useRealtime.tsx`, Supabase realtime client, `apps/api/src/adapters/WorkflowRealtimeEventSink.ts`, `packages/db/src/realtime/workflowBroadcast.ts`, `packages/shared/src/ports/workflowEventSink.ts` | Core event transport adapter; event contracts consumed by assemblies, agent and observability modules | Separate agent-session, project-change and Neuron-execution event streams. Define IDs, ordering, cursors, replay and idempotency in FND-042. |
| HTTP client and transport types | `packages/client/src/{workflows,workspaces,executions,secrets,workflowTemplates}.ts`, `packages/shared/src/utils/authorizeFetch.ts` and client DTOs | Core HTTP client adapter + application facades | The web shell must stop importing `@repo/client` directly. Keep transport DTO mapping at the API boundary and stable application contracts out of the client package. |
| Persistence | `packages/db/src/client.ts`, `schemas/**`, `repository/**`, `services/**`, `migrations/**` | Core server persistence adapters implementing module-owned ports | Controllers currently call repository functions directly. Move ownership/transactions into application/domain operations and core adapters without making core a domain-policy module. |
| UI and presentation | `apps/web/app/**`, `apps/web/components/**`, `apps/web/providers/ThemeProvider.tsx`, local UI components; `packages/ui/` | `apps/web` | Keep routes, accessibility, interaction presentation, themes and editor layout in the app shell. This foundation migration does not authorize visual redesign or layout changes. |

## 3. API route inventory

The Express composition root is `apps/api/src/index.ts`. It mounts the following current transport areas:

| Route family | Current route files | Target application capability |
|---|---|---|
| `/api/v1/workflows` | `routes/workflow.routes.ts` | Project and Assembly operations; currently also contains template, execute and deploy routes |
| `/api/v1/workspaces` | `routes/workspace.route.ts` | Workspace operations |
| `/api/v1/secrets` | `routes/vault.route.ts` | Secret/integration operations |
| `/api/v1/execute/workflow` | `routes/deployment.route.ts` mounted with public execution rate limiting | Public deployed execution transport; replace implementation with Neuron-backed operation |
| `/api/v1/executions` | `routes/execution.route.ts`, `routes/executions.logs.route.ts` | Execution history, status, logs and metrics |
| Slack route | `routes/slack.route.ts` exists but is not mounted by the current `index.ts` | Treat as dormant/unverified; do not assume a working integration |

`workflow.routes.ts` currently mounts both workflow/project controllers and template/workspace/deployment controllers. Controllers such as `workflow.controllers.ts`, `execution.controller.ts`, and `deploy.workflow.controller.ts` import persistence and provider packages directly. The existing `apps/api/src/application/` folder contains legacy execution services/projectors; it is not yet the target `modules/application/api` facade.

## 4. Frontend state, providers and data access

### Providers and hooks

- Root provider composition: `apps/web/app/Provider.tsx` installs theme, auth, vault, tooltip and motion providers.
- Dashboard/workspace composition: `apps/web/app/(root)/Provider.tsx` installs `WorkflowProvider`, `WorkspaceProvider` and `DashboardProvider`.
- Editor composition: `apps/web/app/(editor)/Provider.tsx` installs React Flow, node-output, validation and workflow-session bootstrap providers.
- Domain-bearing contexts currently include `AuthProvider`, `WorkflowProvider`, `WorkspaceProvider`, `VaultProvider` and `DashboardContext`. `ValidationContext` and `NodeOutputContext` combine Assembly validation/output with editor state.
- Domain hooks include `useAuth`, `useWorkflows`, `useWorkspace`, `useVault`, `useDashboard`, `useNodeOutputs`, `useValidation` and `useRealtime`. Workflow/editor hooks include `useReactFlowView`, `useNodeConfigState` and `useEditorPanel`.
- The current `WorkspaceProvider` calls the workflow collection dispatcher when workspaces load or projects move. That is a cross-domain state coordination point to replace through application composition and explicit events/operations.

### Zustand and local persistence

- `apps/web/stores/workflow/graphStore.ts` owns graph content, dirty state and undo/redo history; map executable draft state to Assemblies, while keeping presentation-only state in the web shell.
- `runtimeStore.ts` owns node status, executions and logs; map its UI projection to observability and Neuron execution events.
- `sessionStore.ts` owns editor bootstrap, save, network and running/deploying state; split editor interaction state from domain execution/session state during extraction.
- `uiStore.ts` owns selected node, panel, dialog and other editor UI state; retain this presentation state in `apps/web`.
- `apps/web/stores/workflow/transitions/**`, selectors, adapters, commands and bootstrap code provide the current state transition and orchestration implementation. Preserve their behavior through regression tests during extraction.
- `apps/web/lib/db/workflow.db.ts` uses Dexie for local workflow drafts. Decide explicitly whether local draft persistence remains an app-shell cache or becomes an Assembly-module persistence adapter; it must not be treated as authoritative server persistence.

The current web package manifest does not declare `@repo/client`, and `apps/web` has no direct imports from that package. Existing browser data access still has legacy imports from shared, node, and UI workspace packages; FND-050 therefore includes replacing those accesses with application facades and introducing module-owned TanStack Query definitions. The Project and Assembly modules now own their own query keys and descriptors; FND-050 covers the broader browser server-state migration rather than moving existing query files wholesale.

## 5. Persistence and tenancy findings

The current Drizzle schema files cover Supabase users, workspaces, workflows, graph nodes/edges, global variables, workflow versions/settings/templates, deployments, executions/logs and vault secrets.

Important baseline facts:

- `workflows` records have a required `user_id` and optional `workspace_id`; their current identity is still the legacy Workflow record.
- `workspaces` records have a `user_id` owner field. The current schema does not define workspace membership rows or the agreed Workspace Admin/Editor/Viewer roles.
- The baseline contains no Organization or Organization Membership schema/module and no dedicated Project table.
- The `workflow_nodes` schema stores node type/configuration and canvas `position_x`/`position_y` together. Split editor layout from the Neuron Assembly manifest before treating the current node JSON as canonical Assembly source.
- Existing repository operations generally scope workflow access by `userId`; FND-022 and FND-031 must replace that with trusted organization/workspace authorization and transactional tenant checks. Do not infer that current user ownership is equivalent to the target tenancy model.

These gaps are migration requirements, not permission to weaken the confirmed role model or introduce project-specific ACLs.

## 6. Direct package dependency map

The current app manifests expose the main violations and adapter candidates:

| Consumer | Direct workspace dependencies observed | Target handling |
|---|---|---|
| `apps/web` | `@repo/auth`, `@repo/client`, `@repo/nodes`, `@repo/shared`, `@repo/ui` | Replace product/data access with `modules/application/web`; localize UI; keep framework/runtime packages as host dependencies |
| `apps/api` | `@repo/auth`, `@repo/db`, `@repo/shared`, `@repo/runtime`, `@repo/nodes` | Replace direct imports with `modules/application/api`; move vendor/package access to core server adapters |
| `packages/client` | `@repo/shared` | Retain only as an implementation detail behind the core HTTP adapter |
| `packages/db` | `@repo/shared` | Remove domain-type coupling as owning modules define their contracts; core adapter implements their persistence ports |
| `packages/runtime` | Shared workflow/node contracts and injected executor ports | Temporary legacy runtime; do not add new Clarity product behavior here |

The approved target rule is stricter than the baseline: only core adapters import workspace packages; domain modules and app shells do not. `modules/application` composes product modules and exposes stable web/API facades, but does not become a replacement vendor SDK barrel.

## 7. Ownership conflicts and open migration decisions

1. **User ownership versus organization tenancy:** existing workflows/workspaces are user-owned. The organization/workspace membership model and safe backfill are new work.
2. **Workflow combines Project and Assembly concerns:** split project metadata/revisions from executable Assembly source and editor layout. Preserve an explicit mapping for existing workflow IDs and exports.
3. **Graph storage mixes semantics and layout:** node coordinates currently live beside node configuration. Define independent versioned Assembly and layout contracts before changing writes.
4. **Node packages combine catalogue, schema and execution concerns:** separate typed Capability contracts, catalogue metadata and provider/runtime implementation; do not carry the old node executor into the new architecture.
5. **Legacy execution is still active in the API path:** the API imports `packages/runtime` and `packages/nodes`. FND-040/FND-041 must establish the Neuron adapter and prove parity before FND-052 removes the legacy path.
6. **Browser domain state crosses contexts:** WorkflowProvider and WorkspaceProvider coordinate shared mutable state; graph/runtime/session/UI stores have different target owners and must be separated deliberately.
7. **The target query layer does not exist yet:** no TanStack Query dependency or module-owned query definitions are present in the current web manifest.
8. **GitHub and Eve integration are not implemented in this tree:** the corresponding target contracts/adapters must be introduced as new capabilities, not extracted from assumed existing modules.
9. **Deployment is workflow-snapshot oriented:** define provider-neutral targets/releases and connect them to immutable Neuron build artifacts.
10. **Current security scope is primarily user ID:** organization/workspace checks, secret scoping and runtime project isolation require negative tests before multi-tenant operation.

## 8. Inventory completion and implementation order

FND-001 is complete at the initial baseline-inventory level: the current route, provider, hook, state, client, persistence, schema and runtime surfaces have a proposed target owner, and the known missing capabilities and ownership conflicts are explicit here.

Proceed in dependency order. FND-002 must settle shared contract conventions before FND-010 creates package/module manifests. Do not perform a broad move based only on this map. Every extraction is a vertical slice with tests, an explicit compatibility window and a rollback path.


## 8. Capability and catalogue ownership

- modules/capabilities owns the visual Capability definition, semantic version, input/output schema documents, and descriptive publisher trust evidence. A visual Capability ID is not a Neuron runtime package/reference.
- modules/catalog owns discoverable catalogue records and publication lifecycle. It treats Capability IDs and versions as opaque references and does not import projects or assemblies.
- modules/application/web exposes the Capability catalogue reader/query contract consumed by browser-facing code. The host supplies the reader and QueryClient.
- Trusted publisher authority resolution and catalogue persistence belong behind the server/API boundary. Browser-provided roles and trust labels are not authorization.
- Neuron remains authoritative for runtime resolution, schema interpretation, Assembly compilation, and execution. No nested Assembly or subassembly semantics are introduced.
