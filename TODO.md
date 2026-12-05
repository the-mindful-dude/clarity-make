# Neuron Runtime — Remediation Backlog (TODO)

**Status:** audit-complete; bounded remediation is underway. See `.agents/ledger.yaml` for task-level status and validation evidence.
**Branch:** `refactor/module-boundaries-cleanup` (exact current HEAD is recorded by GitHub; task commits are tracked in `.agents/ledger.yaml`).
**Source of truth:** `.agents/ledger.yaml` holds task state, commits, and approvals. This file is the human-readable audit and remediation backlog required by D-16. It does not replace the ledger.
**Audit origins:** T-200 (architecture map), T-201 (frontend defects), T-202 (backend/baseline), T-203 (UI/UX), T-204 (foundation/deployment), T-205 (security), T-206 (performance), T-207 (architecture review). Every finding below cites `[T-2xx:report-line] source-path:line`.

---

## 1. How to read and execute this backlog

- **Priorities:** `P0` blocks security, data-integrity, or architecture acceptance and must gate release; `P1` blocks correctness of a core user-facing or operational flow; `P2` is measurable quality/copy/layout/resource work; `P3` is deferred or approval-gated opportunity.
- **Status tags:** `[DEFECT]` observed breakage; `[CORRECTION]` required correction to prior work or stale contract; `[FEATURE]` planned capability, not an observed defect; `[COPY/LAYOUT]` user-visible wording/layout work; `[RESOURCE]` rerender/state/timer/resource criterion; `[DECISION]` needs a ruling or ADR; `[VERIFY]` needs measurement or confirmation before edit.
- **Evidence rule:** a citation is the audit's observation at HEAD. Do not treat an audit's inference as observed behavior; where an audit explicitly marked something inferred or unverified, this backlog says so. Browser, load, DB-plan, bundle, and deployment-runtime claims were **not** executed by the read-only audits.
- **Batch rule:** each batch is one bounded lease, one owner, one reviewer, and a recorded specialist sign-off where marked. Batches sharing files must not run in parallel. Implement only after the named dependencies are done and the required ADR/decision is recorded.
- **Ordering rule:** security gates first (D-02), then runtime/architecture, frontend state, design system, database, infrastructure, performance, features, final verification. Database and infrastructure work is now in scope (D-09/D-17).

### Current implementation progress (2026-12-03)

- RT-05.2 saga compensation and RT-02.1 timeout/cancellation safety are implemented and validated; CI run [47093657679](https://github.com/the-mindful-dude/clarity-make/actions/runs/47093657679) passed workspace build, type-check, lint, and tests on commit `13350e2`.
- T-152 migrated the six B1 panel/navigation consumers to Zustand and added a regression test for the graph-navigator panel ID; build, type-check, lint, and tests passed in CI. UI/UX sign-off remains outstanding.
- T-153 migrated the eight B2 observer consumers to Zustand. Its CI run [47096507248](https://github.com/the-mindful-dude/clarity-make/actions/runs/47096507248) passed workspace build, type-check, lint, and full test suite on commit `ed44d27`.
- The T-153 ledger lease originally pointed at a nonexistent `apps/web/nodes/HttpRequestNode.tsx`; the actual component is `apps/web/components/workflow/editor/nodes/HttpRequestNode.tsx`, and the ledger scope has been corrected.
- T-316 remains open pending live database integration and residual tenant-reference verification; repository-level tests do not substitute for those checks.

---

## 2. Verified baseline (do not re-derive; re-run before each gate)

| Check | Verified result | Source |
|---|---|---|
| Full test suite | `31` test files / `165` tests passed, exit 0, 102.43 s | T-202:20, T-149 ledger evidence |
| Type check | per-project `tsc --noEmit --incremental false` for `24` projects: all exit 0 | T-202:21 |
| Turbo type check | `pnpm check-types` → `21/21` tasks at commit `d07f151` | ledger T-149 |
| Web lint | `217 problems (0 errors, 217 warnings)`, exit 0 | T-201:29, T-202:22, T-149 ledger evidence |
| Strict lint probe | `eslint . --max-warnings 0` in `apps/web` → exit 1 with the same 217 warnings (non-declared probe) | T-202:23 |
| Build | Turbo build `21/21` at `d07f151`; read-only audits did not run `pnpm build` | T-202:25, ledger T-149 |
| Node / pnpm | `v20.19.5` / `9.0.0` | T-204:23 |
| Repository size | `684` tracked files; forbidden runtime imports `0`; `@neuron/db` in `apps/web` = `25` matches (23 imports) | T-200:22-24 |

**Baseline correction (ledger:16-20):** audits observed coordinator-owned modifications under `.agents/` made while scaffolding. They were restored from HEAD before implementation leases were granted; they are not user work and are not defects to remediate. Current uncommitted state at task start: modified `.agents/ledger.yaml` and `.agents/decisions/user-decisions.md`, plus eight untracked T-200..T-207 reports. The coordinator persists review records; this task edits only `TODO.md`.

---

## 3. Decisions, supersessions, and program authority

### 3.1 Standing decisions (D-01..D-08)

| ID | Decision | Consequence for this backlog |
|---|---|---|
| D-01 | Preserve HTTP/realtime contracts; allow internal correctness/security fixes | Freeze routes, response shapes, wire strings, retry schedule; internal fixes allowed (`.agents/decisions/user-decisions.md:8`) |
| D-02 | Security fixes are Phase 0 blockers | Phase 0 gates all other implementation |
| D-03 | Repoint `AGENTS.md` to tracked `context/NEURON_ENGINE.md` | Done at T-100; no dangling doc mandate |
| D-04 | Full phased program | All phases below are in scope |
| D-05 | Zustand replaces editor context; consumers migrate in-phase | FE-01/FE-02; internal context shape is deleted, not preserved |
| D-06 | Ledger only; no root `TODO.md` | **Superseded by D-16** — this file is explicitly requested |
| D-07 | Single `ReactFlowProvider`; fix visible canvas targets | FE-02; approved user-visible bug fix |
| D-08 | Library button opens registered Graph Navigator panel | FT-02; approved user-visible fix |

### 3.2 Added decisions (D-09..D-17), per `current_program` and `user-decisions.md:16-33`

| ID | Outcome | Where applied |
|---|---|---|
| D-09 | **Container-first deployment**: production Dockerfile, local Compose, health/readiness, release path. Kubernetes/Helm and registry publish deferred until a target is approved. Supersedes the old plan's "no deployment work" non-goal. | IF-03..IF-05, FT-07 |
| D-10 | **Dev auth adapter** behind an env flag for local-first development; production Supabase behavior unchanged. | IF-07 |
| D-11 | **Keep public execution** for deployments explicitly marked public, with per-deployment/IP quotas, audit logging, payload limits, and visibility rules before security sign-off. | SC-02 |
| D-12 | **Autonomous bounded batches** after this backlog is reviewed: bounded leases, tests, specialist reviews, commits; pause only for newly discovered material ambiguities. | §1 batch rule, §7 work program, §10 final guardrails |
| D-13 | **Add a complete designed light theme** with semantic OKLCH tokens and a working toggle; do not remove the toggle. | DS-01 |
| D-14 | **Improve wording, microcopy, and layouts; add features that close real gaps.** Copy/layout and features are first-class, not post-fix polish. | DS-07, FT-01..FT-06 |
| D-15 | **Strict rerender/state/timer/resource discipline** as measurable acceptance criteria with tests and measurements. | §8, FE-03/FE-04, PF-01..PF-06 |
| D-16 | **Root `TODO.md` explicitly requested.** Supersedes D-06 for this initiative. `.agents/ledger.yaml` remains task-state source of truth; this file is the human-readable backlog. | This document |
| D-17 | **Database schema/table changes and new features authorized**, superseding the implementation-plan non-goal "No database schema migration" (`.agents/reports/implementation-plan.md:68`). All schema work must still be reviewed, forward-compatible migrations. | DB-01..DB-07, FT-01..FT-06 |

`.agents/reports/implementation-plan.md` is historical. Its no-DB and no-deployment non-goals are superseded by D-17 and D-09; D-06 is superseded by D-16. Its "No push to remote" constraint (`implementation-plan.md:69`) remains in force unless the user authorizes otherwise. Earlier ledger residuals (in-memory rate limit, key-name credential filtering, logger pattern gaps, native-prebuild integrity, Node 20 vs Vitest 5) remain open until explicitly closed.

---

## 4. Pre-existing errors carried into the program

These were observed at HEAD and are not caused by the audits:

- Root `start:api` points to `apps/api/dist/apps/api/src/index.js` but tsup emits `dist/index.js`; root `start` contains literal `node node` and a bad `&&` chain (`T-202:31-32`, `package.json:11,13`, `apps/api/tsup.config.ts:4`).
- `ignoreBuildErrors: true` in web build config and `strict: false` at `apps/web/tsconfig.json:10-11` weaken gates; restore strict typing without widening or suppressions (IF-08; `[T-200:42]`, `T-202:35`, `apps/web/next.config.ts:3-19`).
- `@ts-ignore` at `apps/api/src/controllers/workflow.controllers.ts:7`, unreachable 404 branch at `workflow.controllers.ts:295-306`, and stale ADR details weaken correctness and ownership clarity; repair/reconcile them in IF-08 (`[T-200:42]`).
- Wildcard CORS, swallowed fatal process events, dead `requireKey`, empty auth router, mounted `/test` mock route, commented Slack route (`T-200:42`, `T-205:18-19`, `T-207:50`, `apps/api/src/index.ts:21-24,37,45,68-77`).
- `31`-file test suite green but no bundle, DB-plan, browser, or load baselines captured (`T-202:25`, `T-206:26`).
- Vitest 5.1.1 on Node 20 can crash its reporter with `Map.groupBy is not a function` on failure output; passing runs are unaffected (`T-137`, `T-106:60`). Prettier baseline is not clean (`T-106:57`).
- Duplicate `@apply`, duplicate `.text-silver-gradient`, dead `tailwind.config.ts`, create-next-app metadata, 10px toast radius (`T-203:39`, `apps/web/app/layout.tsx:25-28`).
- Stale `apps/api/package-lock.json` alongside canonical `pnpm-lock.yaml`; tracked `packages/shared/.env.local` (contents not read) (`T-202:37`, `T-204:40`).
- Empty `packages/client/src/base.ts`, `deployments.ts`, `packages/nodes/src/types/node.contract.ts`; `tooling/*` declared but empty; `packages/eslint-config` has only `react-internal.js` (no `base.js`/`next.js`) (`T-200:36-37`; confirmed by `glob` of those paths; concrete repair in IF-01.5).
- Out-of-repo consumers of the editor context shim, remote Supabase RLS/broadcast policies, IAM/secrets storage, and full dependency posture remain unverified (`T-200:38`, `T-205:36`, ledger T-144).

---

## 5. Open decisions and risks requiring a ruling before implementation

1. **ADRs before structural work (T-207:44):** runtime kernel/executor-registry ownership; wire/action consolidation; versioned deployment persistence; bounded async execution. Recorded before RT-03..RT-05.
2. **Execution semantics (T-207:47):** parallel vs sequential start nodes; whether node `cache`/`rateLimit`/`concurrency`/`detach`/`logging` fields are planned or stale; durable queue vs in-process pool; intent of side-effecting GET execution; whether `DATABASE_URL` is required at import time; disposition of overlaps with security/infrastructure findings.
3. **Public-execution threat model (T-205:30, D-11):** visibility rules and quota numbers need owner approval before security sign-off; per-process limiter is an accepted single-instance residual only.
4. **Deployment target (T-204:40):** registry/cloud target unapproved; Kubernetes/Helm and registry publish are P3 until approved (D-09).
5. **Unmeasured domains (T-206:26, T-201:35):** bundle, DB `EXPLAIN ANALYZE`, browser traces, load tests, and browser-level UI verification are absent; do not claim performance or visual acceptance until captured.
6. **Node/Vitest engine mismatch (T-137 open risk):** resolve or explicitly accept; do not weaken test discovery to hide it.
7. **Supabase RLS/policies (T-205:36):** remote configuration cannot be verified from this repo; T-205 security sign-off depends on owner verification.

---

## 6. Validation contract — exact commands

Run from repository root unless prefixed. All four root checks must pass for every batch and at final gate.

```bash
pnpm test                 # vitest run (package.json:10)
pnpm check-types          # turbo run check-types --continue (package.json:9)
pnpm lint                 # turbo run lint (package.json:7)
pnpm build                # dotenv -e .env -- turbo run build (package.json:6)
```

Focused checks (verified scripts/config):

```bash
pnpm --filter frontend check-types                  # apps/web/package.json:10
pnpm --filter frontend lint                         # apps/web/package.json:9
pnpm --filter backend check-types                   # apps/api/package.json:9
pnpm exec vitest run apps/api/tests/deployment-payload-validation.test.ts
pnpm exec vitest run apps/api/tests/vault.user-scoping.test.ts apps/api/tests/deployment.user-scoping.test.ts
pnpm exec vitest run apps/api/tests/realtime-wire-contract.test.ts
pnpm exec vitest run apps/web/stores/workflow
pnpm exec vitest run --project api
pnpm exec vitest run --project web
pnpm exec vitest run --project packages
```

`vitest.config.mts:11-47` defines the `api`, `web`, and `packages` projects; DOM suites opt in with `@vitest-environment happy-dom` (`vitest.config.mts:31`). Add focused suites for every batch below; never skip, weaken, or delete an existing test to obtain a green run.

Boundary greps (expectation after the relevant batch; baseline in parentheses):

```bash
git grep -n "@neuron/db" -- apps/web                       # 0 (baseline 25 at T-200:24)
git grep -n "@neuron/db" -- packages/runtime/src           # 0 (baseline 0 at T-200:23)
git grep -n "WorkflowEditorContext" -- apps/web            # 0 after FE-01
git grep -n "ReactFlowProvider" -- apps/web                # one provider after FE-02 (T-200:16)
git grep -n -E "#[0-9a-fA-F]{3,8}" -- apps/web/app apps/web/components apps/web/providers   # 0 in DS scope (baseline 27 files at T-203:24)
git grep -n -E "(bg|text|border)-(neutral|slate|white|black|emerald|red|indigo|zinc)" -- apps/web  # 0 (baseline 1420 at T-203:25)
git grep -n -E "text-\[(9|10|11)px\]" -- apps/web          # 0 (baseline 227 at T-203:26)
git grep -n -E "duration-(200|300|400)|animate-(pulse|ping)" -- apps/web  # 0 (baseline 122 at T-203:26)
git grep -n "prefers-reduced-motion" -- apps/web           # present (baseline 0 at T-203:26)
git grep -n "vm2" -- packages apps                         # 0 (T-103/T-205 control)
```

Notes: `pnpm build` regenerates `apps/web/tsconfig.json`; restore it after build and verify with `git diff -- apps/web/tsconfig.json` (ledger T-122 residual). CI is currently `main`-only with floating action tags, `pnpm install` without `--frozen-lockfile`, and no `permissions` block (`.github/workflows/ci.yml:3-44`); IF-02 repairs this.

---

## 7. Work program

### PHASE 0 — Security gates (P0; D-02, D-11)

#### Batch SC-01 — Execution-log IDOR on mutation
- **Priority:** P0. **Depends:** none (characterization tests first). **Owner:** bugfixer. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-205:13] apps/api/src/controllers/execution.logs.controller.ts:53-75`, `packages/db/src/repository/execution.logs.repository.ts:13-24` — user ID extracted but not used in update.
- [x] SC-01.1 `[DEFECT]` Scope log update **and delete** paths to the authenticated owner/workspace; no cross-user mutation.
- [x] SC-01.2 Negative tests fail on baseline (cross-user PATCH/DELETE return 404 with no row change); owner success shapes unchanged.
- **Validation:** new `apps/api/tests/execution-log-scoping.test.ts` (new), `pnpm exec vitest run apps/api/tests/execution-log-scoping.test.ts`, `pnpm test`, `pnpm check-types`, `pnpm lint`.
- **Done when:** security sign-off recorded; frozen log response shapes unchanged (D-01).

#### Batch SC-02 — Public execution controls (D-11) and private lockout
- **Priority:** P0. **Depends:** SC-01 (same API surface). **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-205:14] apps/api/src/routes/deployment.route.ts:6`, `apps/api/src/application/deployed-execution.service.ts:36-73`; existing controls at `[T-205:12] apps/api/src/index.ts:34-43` and `apps/api/src/schemas/webhook-data.ts:12-67`.
- [x] SC-02.1 `[DEFECT]` Keep public execution only for explicitly public deployments; add per-deployment and per-IP quotas, audit logging, payload limits, and visibility rules before sign-off (D-11).
- [x] SC-02.2 `[CORRECTION]` Add private-path lockout/throttle; retain timing-safe key comparison and header-only key auth (`X-Neuron-Key`; `api_key` query rejected per ledger T-106).
- [x] SC-02.3 `[VERIFY]` Record quota values and visibility rules as an approved decision; per-process limiter remains an accepted single-instance residual (ledger T-106/T-107).
- [x] SC-02.4 `[DECISION]` Resolve side-effecting GET execution intent (`T-207:47`) without changing frozen routes unless the user rules otherwise.
- **Validation:** `pnpm exec vitest run apps/api/tests/public-execution-auth.test.ts apps/api/tests/execution-rate-limit.test.ts apps/api/tests/deployment-payload-validation.test.ts`, `pnpm test`, `pnpm check-types`, `pnpm lint`.
- **Done when:** security re-review approves D-11 controls; no frozen response-shape or retry-schedule change.

#### Batch SC-03 — Plaintext secret reveal minimization
- **Priority:** P0. **Depends:** SC-01. **Owner:** bugfixer. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-205:15] apps/api/src/controllers/vault.controllers.ts:68-83`; unused assertion at `[T-205:39] vault.controllers.ts:11`.
- [x] SC-03.1 `[DEFECT]` Stop returning decrypted secrets by default; if the UI requires reveal, add re-auth, audit event, and no-cache headers.
- [x] SC-03.2 `[CORRECTION]` Remove or justify the `VAULT_SECRET` non-null assertion (`vault.controllers.ts:11`, ledger T-105 residual).
- [x] SC-03.3 `[RESOURCE]` Ensure secret payloads never enter logs; retain redacting-logger contract and tests (ledger T-105a).
- **Validation:** focused vault suites plus `pnpm test`, `pnpm check-types`, `pnpm lint`.
- **Done when:** security confirms no plaintext secret response without compensating controls.

#### Batch SC-04 — Telemetry mutation endpoints
- **Priority:** P0. **Depends:** SC-01. **Owner:** bugfixer. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-205:16] apps/api/src/controllers/execution.controller.ts:105-133`, `execution.logs.controller.ts:11-48`.
- [x] SC-04.1 `[DEFECT]` Restrict client-provided telemetry mutation to an internal runtime role; validate payloads strictly; reject unauthenticated writes.
- [x] SC-04.2 `[VERIFY]` Negative tests prove external callers cannot alter execution state or logs.
- **Validation:** focused API suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch SC-05 — CORS, body limits, authenticated execution limits
- **Priority:** P0. **Depends:** SC-01. **Owner:** foundation (API glue). **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-205:17] apps/api/src/index.ts:22-24`; `[T-206:18] apps/api/src/index.ts:24`, `execution.route.ts:24`; `[T-204:36] env-driven allowlist`.
- [x] SC-05.1 `[DEFECT]` Replace `origin: "*"` with an env-driven CORS allowlist; document allowed origins in `.env.example` (IF-01).
- [x] SC-05.2 `[RESOURCE]` Add an explicit JSON body-size limit to `express.json()`; reject oversized payloads with a structured error.
- [x] SC-05.3 `[RESOURCE]` Rate-limit authenticated execution; retain public limiter semantics (D-11).
- **Validation:** focused API suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.
- **Done when:** security sign-off; no change to success response shapes (D-01).

#### Batch SC-06 — Dead auth middleware, prefix collision, mock route
- **Priority:** P0. **Depends:** none. **Owner:** bugfixer. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-205:18] apps/api/src/middleware/auth.ts:5-27`, `packages/shared/src/constants/index.ts:56`; `[T-207:19] routes/auth.routes.ts:1-5`, `index.ts:37-44`; `[T-207:50] /test` route.
- [x] SC-06.1 `[DEFECT]` Delete or repair the unused/broken `requireKey` middleware (Express header access is wrong at `auth.ts:5-27`).
- [x] SC-06.2 `[CORRECTION]` Unify the secret-prefix constant collision (`packages/shared/src/constants/index.ts:56`).
- [x] SC-06.3 `[VERIFY]` Gate or remove the mounted `/test` mock route; confirm no production exposure.
- [x] SC-06.4 `[VERIFY]` Confirm no duplicate dotenv load remains (`apps/api/src/index.ts:17` plus dev script `-r dotenv/config` at `apps/api/package.json:10`).
- **Validation:** focused API auth suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch SC-07 — Logging and process handlers
- **Priority:** P0. **Depends:** none. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-205:19] deploy.workflow.controller.ts:18,75,86,97,109,128,138,150,156,186,210`, `execution.controller.ts:67,77`, `vault.controllers.ts:15,32,56,80`; `[T-205:19] apps/api/src/index.ts:68-76` continues after `uncaughtException`; `[T-204:17] packages/shared/src/utils/logger.ts:66-99`.
- [x] SC-07.1 `[DEFECT]` Route all raw `console.*` in API controllers through the redacting logger; keep benign diagnostic fields (ledger T-105a).
- [x] SC-07.2 `[DEFECT]` Fail fast on `uncaughtException` and `unhandledRejection` (flush fatal logs, then exit non-zero); never log raw rejection reasons/promises.
- [x] SC-07.3 `[CORRECTION]` Make the global error handler typed and structured (`apps/api/src/index.ts:48-57`).
- **Validation:** redaction suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch SC-08 — Realtime payload validation boundary
- **Priority:** P0. **Depends:** SC-01. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-200:39]` arbitrary strings forwarded without schema; `[T-201:25] apps/web/stores/workflow/adapters/workflowRealtime.ts:13-16,50-67`; boundary confirmed at `[T-145] WorkflowRealtimeEventSink.emit`; `[T-202:41]` untyped global handler/swallowed events.
- [x] SC-08.1 `[DEFECT]` Validate payloads at `WorkflowRealtimeEventSink.emit`; drop malformed events without emitting.
- [x] SC-08.2 `[CORRECTION]` Preserve literal channel/event strings (`workflow_<id>`, `workflow_action`, `NODE_EXECUTION_START/SUCCESS/ERROR`) per ledger T-111.
- [x] SC-08.3 `[VERIFY]` Negative cases cover malformed/extra-field events and oversized node IDs, proving no wire send or channel creation.
- **Validation:** `pnpm exec vitest run apps/api/tests/realtime-wire-contract.test.ts`, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Gate G0 — Security re-review
- **Priority:** P0. **Depends:** SC-01..SC-08. **Owner:** security. **Reviewer:** reviewer. **Sign-off:** security.
- [x] G0.1 Explicit written sign-off that T-205 HIGH/MEDIUM findings are resolved or explicitly accepted with D-11 controls; no other batch may be accepted before this gate.

### PHASE 1 — Runtime and architecture (P0/P1; T-207)

#### Batch RT-01 — ADRs and characterization tests
- **Priority:** P0. **Depends:** G0. **Owner:** architect. **Reviewer:** reviewer. **Sign-off:** architect.
- **Evidence:** `[T-207:44]` four required ADRs; `[T-207:47]` open questions; `[T-207:34]` characterize before behavior change.
- [ ] RT-01.1 `[DECISION]` Record ADRs for runtime kernel/executor-registry ownership, wire/action consolidation, versioned deployment persistence, and bounded async execution.
- [ ] RT-01.2 `[DECISION]` Resolve start-node parallelism, policy-field intent, queue type, GET execution intent, and `DATABASE_URL` import-time requirement.
- [ ] RT-01.3 `[VERIFY]` Characterization tests pin current execution semantics before RT-02..RT-05 changes behavior.
- **Validation:** `pnpm test`, `pnpm check-types`; ADR files approved by architect (governance files owned by coordinator/architect, not this lease).

#### Batch RT-02 — Timeout, clocks, duplicate emits, node mapping
- **Priority:** P0. **Depends:** RT-01. **Owner:** bugfixer. **Reviewer:** reviewer. **Sign-off:** architect + performance (listed paths, T-206:29).
- **Evidence:** `[T-206:12] packages/runtime/src/utils/executionHelpers.ts:5-16` (`timeoutMs = 1`, never cleared), `executionPolicy.ts:13-14`, `nodeRunner.ts:41-49,62-70`; `[T-207:14] packages/runtime/src/execution/runtime.ts:21-34,90-91,140-145,166-170,218-226`; `[T-207:14] Date.now()` at `runtime.ts:151` vs `performance.now()` at `packages/shared/src/utils/telemetry.ts:19-20`; `[T-200:35] Logic.Delay → conditionNodeExecutor` at `packages/nodes/src/server/index.ts:29`.
- [ ] RT-02.1 `[DEFECT]` Remove the 1 ms default; make policy absence explicit; clear timers and cancel underlying work on timeout (`T-206:23` observed rejection at 11.73/2.09/1.34 ms with `underlyingFinished=false`).
- [ ] RT-02.2 `[DEFECT]` Emit `node.failed` exactly once per failure; preserve payloads and retry schedule.
  - Implementation progress (2026-12-03): added per-execution failure-event deduplication so an error during fallback/error-route traversal cannot emit a second `node.failed` for the original node; added a runtime characterization regression test for an invalid fallback reference. CI/test execution remains pending for this change.
- [ ] RT-02.3 `[CORRECTION]` Use one clock for duration telemetry; keep wire payload shape unchanged.
- [ ] RT-02.4 `[CORRECTION]` Map `Logic.Delay` to the delay executor; add registry test.
- [ ] RT-02.5 `[CORRECTION]` Remove misleading raw console logs from the runtime loop (`runtime.ts:213-215`).
- [ ] RT-02.6 `[DEFECT]` **Priority:** P0. **Depends:** RT-01.3; bounded by RT-05.1/PF-03.1. **Owner:** bugfixer. **Reviewer:** reviewer. **Sign-off:** architect + performance. Make per-execution traversal state (`executed`, `success`, `failed`, `running`, incoming/outgoing/node maps, context/global variables, `finalResponse`) explicit and owned by one execution instance, not hidden mutable class state (`runtime.ts:21-34`) shared across `Promise.all` fan-out (`:90-91,218-226`); RT-01.3 characterization tests pin behavior before the ownership change. **Validation:** concurrent-fan-out test proves no cross-execution leakage and unchanged wire payloads; `pnpm exec vitest run --project packages`, `pnpm test`, `pnpm check-types`, `pnpm lint`.
- **Validation:** `pnpm exec vitest run --project packages`, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch RT-03 — Versioned graph/config/wire contracts
- **Priority:** P0. **Depends:** RT-01. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** architect.
- **Evidence:** `[T-207:15] packages/runtime/src/types/index.ts:7-21`, `apps/api/src/application/execute-workflow.use-case.ts:17-26`, `apps/api/src/schemas/deployment.ts:6-16`, `packages/shared/src/utils/execution.ts:15-23`; `[T-207:20] apps/web/types/index.ts:5-8,74-85`, `constants/index.ts:141-164`; `[T-200:17] packages/db/src/realtime/workflowBroadcast.ts:3-24`.
- [ ] RT-03.1 `[DEFECT]` Replace `any`-typed graph/config contracts with one versioned schema family in shared/client.
- [ ] RT-03.2 `[CORRECTION]` Validate at the API boundary; consolidate wire enums while preserving literal strings (D-01, ledger T-111).
- [ ] RT-03.3 `[VERIFY]` Downgrade/upgrade test proves older payload versions remain readable or fail with a structured error.
- **Validation:** `pnpm exec vitest run apps/api/tests/deployment-payload-validation.test.ts apps/api/tests/realtime-wire-contract.test.ts`, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch RT-04 — Executor registry injection and duplicate engine removal
- **Priority:** P1. **Depends:** RT-01, RT-03, FE-01 (shim boundary). **Owner:** coder. **Reviewer:** architect. **Sign-off:** architect.
- **Evidence:** `[T-207:16] apps/api/src/engine/node.registry.ts:12-49`, `branching.ts:8`, commented `node.runtime.ts:1-65`, `resolveTemplate.ts:1-98`; `[T-207:17] nodeRunner.ts:1,11`, `packages/nodes/src/server/index.ts:15-29`, `client/index.ts:31-35`; `[T-202:40]` duplicate node.failed emits; ledger T-130/T-112 residuals.
- [x] RT-04.1 `[DEFECT]` Inject the executor registry through the API composition root; runtime no longer imports the concrete node package.
- [x] RT-04.2 `[CORRECTION]` Delete unused legacy API registry, transform/config resolver, node runtime, and branching duplicates after importer scan; keep the active application use-case as the sole orchestration implementation.
- [x] RT-04.3 `[VERIFY]` CI boundary/import scan and `pnpm build` prove no dangling importer; full boundary/build/type-check/lint/test pipeline passed in run 47107364734.
- **Validation:** `git grep -n "node.registry\|resolveTemplate" -- apps packages`, `pnpm build`, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch RT-05 — Bounded async execution and compensating actions
- **Priority:** P1. **Depends:** RT-01, RT-02. **Owner:** coder. **Reviewer:** architect. **Sign-off:** architect + performance.
- **Evidence:** `[T-207:18] apps/api/src/application/internal-execution.service.ts:33-56` fire-and-forget `void`; `[T-206:13] runtime.ts:82-103,105-194,196-227`; `[T-202:40]` unbounded `Promise.all`, module-level `executionOrderMap`; `[T-206:35]` semaphore waiter queue; `context/NEURON_ENGINE.md:177-182,385-396` requires compensating actions/failure isolation; `[T-207:14] runtime.ts:112,141-145,166-170,186-190` awaited sink.
- [ ] RT-05.1 `[DEFECT]` Replace fire-and-forget with an owned queue/pool with deadlines, cancellation, and explicit status transitions.
  - Implementation progress (2026-12-01): added a process-shared bounded pool (4 active / 100 queued), execution handles, cooperative AbortSignal cancellation, configurable wall-clock deadline (`WORKFLOW_EXECUTION_TIMEOUT_MS`, default 300000ms), explicit pending/running/success/failed/timeout/cancelled states, bounded in-memory dead letters (100 entries), and internal-execution service integration. Pool saturation returns HTTP 503. Focused pool and service tests added; validation remains pending. Cancellation is cooperative: non-abort-aware node executors continue occupying their slot until they settle. Dead letters are process-local and not durable across restarts.
- [ ] RT-05.2 `[CORRECTION]` Implement compensating-action/fallback execution paths promised by the runtime contract.
  - Implementation progress (2026-12-01): confirmed explicit `fallbackNodeId` and error/timeout/retry-exhausted edge routing already exist. Added characterization coverage for fallback and retry-exhausted routing. User approved the opt-in saga model (D-24 / ADR T-313): optional `executionConfig.compensationNodeId`, registration only after successful node completion, sequential reverse-completion compensation on fatal failure or cancellation, original output/failure context injection, isolated compensation failures, and graph-reference validation. Runtime, shared v1 config schemas, tests, and engine documentation updated. Compensation remains in-memory/best-effort; durable recovery and idempotency guarantees are not implemented. Existing per-node timeout handling does not abort the underlying executor promise, so a timed-out side effect or compensation handler may continue while later compensation starts; RT-02.1 must close this race. Validation remains pending.
- [ ] RT-05.3 `[RESOURCE]` Bound fan-out and waiter queues; no unbounded growth under load test (PF-01).
  - Implementation progress (2026-12-01): each workflow execution now caps active node executors at 10 and queued node waiters at 100; queued waiters are removed on abort. Focused semaphore tests added; stress/full-suite validation remains pending.
- [ ] RT-05.4 `[RESOURCE]` **Priority:** P1. **Depends:** RT-01.3, RT-05.1. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** architect + performance. Decouple/bound the awaited sink at `runtime.ts:112,141-145,166-170,186-190` so slow or failing emitters cannot stall execution flow; use an owned queue/pool with backpressure and no unbounded growth, while preserving frozen wire strings and payload contracts. **Validation:** sink-latency/failure tests prove execution completes independently and event names/payloads remain unchanged; `pnpm exec vitest run --project api`, `pnpm test`, `pnpm check-types`, `pnpm lint`.
  - Implementation progress (2026-12-01): runtime now dispatches unchanged domain event payloads into a per-execution FIFO dispatcher (1,000 buffered events; one in-flight sink call). Slow sinks no longer block node execution; sink failures are logged and isolated. On saturation, newest events are explicitly rejected and an overflow error is logged. Focused latency, FIFO, failure-isolation, and capacity tests added; execution/CI validation remains pending. Queue is in-process and events may be lost on process termination or saturation; durable delivery is not implemented.
- **Validation:** `pnpm exec vitest run --project api`, `pnpm test`, `pnpm check-types`, `pnpm lint`; architect ruling on durable vs in-process queue (RT-01.2).

#### Batch RT-06 — Node policy surface
- **Priority:** P1. **Depends:** RT-01. **Owner:** coder. **Reviewer:** architect. **Sign-off:** architect.
- **Evidence:** `[T-207:22] packages/shared/src/types/nodes.ts:64-83`, `sdk/nodes-sdk/src/utils.ts:82-101` expose `cache`/`rateLimit`/`concurrency`/`detach`/`logging` not handled at `executionPolicy.ts:4-20`.
- [ ] RT-06.1 `[DECISION]` Rule whether these fields are planned or stale (T-207 open question).
- [ ] RT-06.2 `[FEATURE]` If planned, implement them in policy enforcement with tests; if stale, remove from public types and node SDK.
- [ ] RT-06.3 `[FEATURE]` Expose only implemented policies in the editor UI (FT-04).
- **Validation:** `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch RT-07 — API/web boundary and DTO contracts
- **Priority:** P1. **Depends:** RT-03, FE-01. **Owner:** coder. **Reviewer:** architect. **Sign-off:** architect.
- **Evidence:** `[T-200:15] apps/api/src/controllers/workflow.controllers.ts:2-13`, `deploy.workflow.controller.ts:1-13`, `apps/web/lib/utils.ts:18`, `providers/WorkflowProvider.tsx:12` (25 web→DB matches); `[T-207:19-20] apps/web/types/index.ts`, `packages/client/src/workflows.ts:9`, `packages/db/src/client.ts:6-9`; ledger T-131.
- [ ] RT-07.1 `[CORRECTION]` Migrate web consumers from DB rows to shared/client DTOs; zero web→`@neuron/db` imports.
- [ ] RT-07.2 `[CORRECTION]` Move controllers off direct DB imports into repository/application interfaces.
- [ ] RT-07.3 `[DEFECT]` Introduce structured errors and gate/remove `/test` (coordinated with SC-06.3).
- **Validation:** `git grep -n "@neuron/db" -- apps/web` → 0, `pnpm check-types`, `pnpm test`, `pnpm lint`.

#### Batch RT-08 — CI boundary gates
- **Priority:** P1. **Depends:** RT-04, RT-07, FE-01, FE-02. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** architect.
- **Evidence:** ledger T-124/T-131 gates; `.github/workflows/ci.yml:3-44` currently has no boundary gates.
- [ ] RT-08.1 `[CORRECTION]` Add CI steps for the boundary greps in §6 (web→DB, runtime→DB, editor context, cross-package relative imports, single ReactFlowProvider).
- [ ] RT-08.2 `[VERIFY]` Gate fails on a deliberately reintroduced import; no source workaround allowed to pass.
- **Validation:** CI dry run plus `pnpm test`, `pnpm check-types`, `pnpm lint`, `pnpm build`.

### PHASE 2 — Frontend state, rerender, and correctness (P0/P1; D-05, D-07, D-08, D-15)

#### Batch FE-01 — Zustand consumer migration and shim deletion
- **Priority:** P0. **Depends:** RT-01 (context shape frozen decision), G0. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-200:16] apps/web/providers/WorkflowEditorProvider.tsx:3-10,130-182,389-394`, `app/(editor)/Provider.tsx:15`, `editor/[workflowId]/page.tsx:10`; `[T-201:18]` duplicate provider; ledger T-123..T-124, T-141, T-148 (27 consumers in five batches).
- [x] FE-01.1 `[CORRECTION]` Migrate all 27 consumers in the approved disjoint batches B1..B5 (ledger T-152..T-156) with no direct dispatch.
- [x] FE-01.2 `[CORRECTION]` Delete the temporary shim, editor context, realtime hook, and duplicate implementations once every consumer is migrated.
- [x] FE-01.3 `[RESOURCE]` Keep object selectors memoized (`useShallow`) and single-store subscriptions; no render cascades (ledger T-121/T-150).
- [x] FE-01.4 `[VERIFY]` `git grep -n "WorkflowEditorContext" -- apps/web` → 0 in application source; no save-on-load and no new visible error toasts (ledger T-122 regression contract).
- **Validation:** `pnpm exec vitest run apps/web/stores/workflow`, `pnpm test`, `pnpm check-types`, `pnpm lint`, `pnpm build`.

#### Batch FE-02 — Canvas ownership, selection, DnD, Library/Graph Navigator
- **Priority:** P0. **Depends:** FE-01. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-201:19] apps/web/components/workflow/editor/Editor.tsx:79-102,209-222` (double selection write, local duplicated graph state, empty DnD handler); `[T-200:16]`/`[T-201:18]` duplicate ReactFlowProvider; D-07/D-08; ledger T-156.
- [ ] FE-02.1 `[DEFECT]` Keep exactly one `ReactFlowProvider`; target fitView/setNodes/template insertion at the visible canvas (D-07).
- [ ] FE-02.2 `[DEFECT]` Remove double selection writes and the local duplicate graph state; store is the single owner.
- [ ] FE-02.3 `[DEFECT]` Implement the empty drag-and-drop handler or remove the affordance; no inert interactions.
- [ ] FE-02.4 `[FEATURE]` Make the Library button open the registered Graph Navigator panel (D-08) with UI sign-off.
- [ ] FE-02.5 `[RESOURCE]` Assert no extra renders on selection/template insertion via render-count tests.
- **Validation:** `pnpm exec vitest run apps/web/tests/workflow-editor-shim.test.tsx`, `pnpm test`, `pnpm check-types`, `pnpm lint`, `pnpm build`.

#### Batch FE-03 — Draft persistence, autosave, timers
- **Priority:** P0. **Depends:** FE-01. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-201:20] apps/web/stores/workflow/bootstrap/WorkflowSessionBootstrap.tsx:80-102` (undebounced Dexie write, autosave skipped for unsynced draft); ledger T-121 pins 100/200 ms graph debounce, 200 ms sync delay, 3 s autosave, 5-step retry.
- [ ] FE-03.1 `[DEFECT]` Debounce Dexie persistence; never skip autosave for an unsynced dirty draft.
- [ ] FE-03.2 `[RESOURCE]` Clear all timers/listeners on unmount/session reset; no writes after teardown (D-15).
- [ ] FE-03.3 `[VERIFY]` Fake-timer tests assert call counts and retry/backoff; no data loss on refresh.
- **Validation:** `pnpm exec vitest run apps/web/stores/workflow`, `pnpm test`, `pnpm check-types`.

#### Batch FE-04 — Provider state hygiene and error handling
- **Priority:** P1. **Depends:** FE-01. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-201:21] AuthProvider.tsx:83-92`, `NodeOutputContext.tsx:28`, `VaultProvider.tsx:83`, `hooks/workflow/config/useNodeConfigState.ts:42-63`; `[T-201:22] WorkflowProvider.tsx:74-142`, `DashboardContext.tsx:39-164`, `WorkspaceProvider.tsx:50-212`.
- [ ] FE-04.1 `[RESOURCE]` Memoize inline context values; move state updater side effects out of updater functions.
- [ ] FE-04.2 `[CORRECTION]` Move reducers out of components; restore dropped refresh; replace global mutable id.
- [ ] FE-04.3 `[DEFECT]` Replace shallow rollback with a correct snapshot; add missing `catch` branches with observable errors.
- [ ] FE-04.4 `[RESOURCE]` Add subscription/fetch-abort tests; no state write after unmount (D-15).
- **Validation:** focused web provider suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch FE-05 — Auth provider routing and redirect targets
- **Priority:** P0. **Depends:** IF-07 (dev auth adapter). **Owner:** bugfixer. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-201:12] apps/web/components/auth/AuthForm.tsx:13-28,55-75` (provider ignored; Google wired to GitHub handler); `[T-201:13] providers/AuthProvider.tsx:79` → `/sign-in`, `app/auth/callback/route.ts:30` → `/auth/auth-code-error` with no matching route files.
- [ ] FE-05.1 `[DEFECT]` Wire each auth provider to its correct handler; remove ignored provider selection.
- [ ] FE-05.2 `[DEFECT]` Add the `/sign-in` and `/auth/auth-code-error` redirect targets (or correct the redirects) and cover callback failure paths.
- [ ] FE-05.3 `[VERIFY]` Confirm production Supabase behavior unchanged; dev adapter only behind env flag (D-10).
- **Validation:** focused web auth suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch FE-06 — Integrations and vault controls
- **Priority:** P1. **Depends:** SC-03, IF-07. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-201:14] app/(root)/dashboard/(settings)/settings/integrations/page.tsx:26-57,187-200,277-281,309-311` (mock connections, no-op controls, missing `/api/auth/*`); `[T-201:15] settings/vault/page.tsx:69,83-89,264-267` (hardcoded secret, no copy handler, empty delete dialog); `[T-201:24] apps/web/lib/utils.ts:16` (Node `crypto` in client utils).
- [ ] FE-06.1 `[DEFECT]` Replace mock connections/no-op handlers with real API-backed controls or clearly disabled states with explanation.
- [ ] FE-06.2 `[DEFECT]` Remove the hardcoded secret; implement copy and confirm-delete flows with audit events (SC-03).
- [ ] FE-06.3 `[CORRECTION]` Remove Node `crypto` import from shared client utils (`lib/utils.ts:16`).
- **Validation:** focused web settings suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch FE-07 — Dashboard data and functional navigation
- **Priority:** P1. **Depends:** FE-04. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-201:23] components/dashboard/Dashboard.tsx:42-51,75-77,93`, `MetricGrid.tsx:17-19`, `ExecutionChart.tsx:12-15`; `[T-201:16] navigation/nav-main.tsx:47-63`, `nav-workspace.tsx:50-62`, `nav-user.tsx:52-58,90-112`, `app-sidebar.tsx:146`.
- [ ] FE-07.1 `[DEFECT]` Replace mock dashboard data with real API reads and explicit empty/error/loading states.
- [ ] FE-07.2 `[DEFECT]` Fix dead links, raw `<a>`, nested buttons, and missing `/settings` target; add keyboard activation.
- [ ] FE-07.3 `[CORRECTION]` Resolve duplicate sidebar scaffold with DS-04 (single owner).
- **Validation:** focused web navigation suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch FE-08 — Landing runtime lifecycle
- **Priority:** P1. **Depends:** none; coordinate with DS-03/PF-04. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer + performance.
- **Evidence:** `[T-201:17] hooks/landing/useSceneRuntime.tsx:27-90,126-140`, `components/landing/SceneView.tsx:19-62`, `NavigationOverlay.tsx:57-58,89-90`; `[T-206:17] app/page.tsx:15-50`.
- [ ] FE-08.1 `[DEFECT]` Remove unreachable branches and fix the backward transition; make CTAs functional.
- [ ] FE-08.2 `[RESOURCE]` Clean up unused animation listeners/timers on unmount; no state update after navigation (D-15).
- **Validation:** focused web landing suites, `pnpm test`, `pnpm check-types`; visual acceptance in DS-03.

### PHASE 3 — Design system, copy/layout, accessibility (P1/P2; D-13/D-14)

#### Batch DS-01 — Semantic token foundation and light theme
- **Priority:** P1. **Depends:** FE-01 (shared UI); coordinate with FE-07/DS-04. **Owner:** ui-ux-designer. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-203:12] apps/web/app/layout.tsx:44` hardcodes `dark`, `app/Provider.tsx:11-16` uses `defaultTheme="system"`, `components/ModeToggle.tsx:15` never imported, `globals.css:5` descendant-scoped dark variant; `[T-203:14] globals.css:90-92,190-201,232-234,236-249,252-254,273-278,297-403`; `[T-203:24]` 27 raw-hex files; `[T-203:25]` 1,420 standard color utilities; `[T-203:39]` duplicate `@apply`, duplicate `.text-silver-gradient`, dead `tailwind.config.ts`.
- [x] DS-01.1 `[CORRECTION]` Make semantic OKLCH tokens authoritative (dark + complete light theme); wire the existing `ModeToggle` in the app, landing and editor shells and remove the hardcoded `dark` class (D-13).
- [ ] DS-01.2 `[CORRECTION]` Eliminate raw hex and standard color utilities in scope; no solid color blocks where the glow protocol applies.
- **Progress:** Migrated dashboard, chart, status, workflow-card, auth, navigation menus, landing scene indicator, identity hero, and runtime demo to semantic theme tokens. The full T-203 inventory (27 raw-hex files / ~1,420 utility usages) remains incomplete.
- [x] DS-01.3 `[CORRECTION]` Remove duplicated `@apply`, duplicate gradient class, and dead Tailwind v3 config; move the plugin and custom animation into Tailwind v4 CSS directives.
- [ ] DS-01.4 `[VERIFY]` Both themes pass contrast checks and design-token boundary greps in §6.
- **Progress:** Added computed WCAG AA contrast tests for foreground, muted foreground, primary foreground, success, warning, and destructive text pairs in both light/dark themes; adjusted light success/warning OKLCH values. Full token boundary grep and visual design review remain.
- **Validation:** `git grep` token checks from §6, focused web style tests, `pnpm lint`, `pnpm build`.

#### Batch DS-02 — Geometry, radius, borders, spacing
- **Priority:** P2. **Depends:** DS-01. **Owner:** ui-ux-designer. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-203:18] globals.css:58 --radius: 0.625rem`, `ui/card.tsx:10`, `ui/button.tsx:8,25-30`; `[T-203:27]` `rounded-4xl` 0, tight gaps 292 vs `gap-6/8` 28; `context/DESIGN_RULES.md:41-45,55-58,90`.
- [ ] DS-02.1 `[COPY/LAYOUT]` Bento containers 24–32px, interactive components 12–16px, pill-shaped high-frequency controls.
- [ ] DS-02.2 `[COPY/LAYOUT]` Use 1px ghost borders (`border-border`) and diffused shadows; no hard drop shadows.
- [ ] DS-02.3 `[COPY/LAYOUT]` Restore `gap-6/8` bento rhythm; fix 10px toast radius.
- **Validation:** visual review plus `git grep -n "rounded-4xl" -- apps/web`, `pnpm lint`.

#### Batch DS-03 — Motion, reduced motion, landing transitions
- **Priority:** P1. **Depends:** DS-01, FE-08. **Owner:** ui-ux-designer. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-203:13] app/(auth)/auth/page.tsx:17-58`, `globals.css:204-229`, `Dashboard.tsx:116-127`, `SceneView.tsx:64-72`; `[T-203:26]` 122 fast/aggressive motion usages, 0 reduced-motion references; `context/DESIGN_RULES.md:70-80`.
- [ ] DS-03.1 `[CORRECTION]` Use `duration-500`/`duration-700` with `cubic-bezier(0.4,0,0.2,1)` where motion communicates state; remove decorative pulse/bounce.
- [x] DS-03.2 `[RESOURCE]` Add `prefers-reduced-motion` support across animated surfaces; CSS disables non-essential animation/transition durations and MotionConfig respects the OS preference for JS-driven motion. Regression coverage added.
- [ ] DS-03.3 `[COPY/LAYOUT]` Verify landing scene transitions and CTA states end-to-end (FE-08.1).
- **Validation:** reduced-motion grep, focused web tests, visual sign-off.

#### Batch DS-04 — Sidebar unification, focus/keyboard, duplicate IDs
- **Priority:** P1. **Depends:** FE-07. **Owner:** ui-ux-designer. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-203:15] components/sidebar/Sidebar.tsx:1-200` unused demo scaffold, `app-sidebar.tsx:66-138,162-178,190-196` mock teams/projects/dead `#`/hardcoded `isActive`; `[T-203:16] nav-routes.tsx:37-38`, `WorkflowCard.tsx:26-31,36,41,46-72,97-106`, `ui/input.tsx:12`, `nav-workspace.tsx:66`; `[T-203:17] app/layout.tsx:42`, `ui/sidebar.tsx:172,187,382,454`, `ui/json-viewer.tsx:483,689,745,911,933`, `globals.css:256-266`.
- [x] DS-04.1 `[CORRECTION]` Remove the unused sidebar demo scaffold and mock teams/projects; the app sidebar now contains the Clarity Make brand and real application routes.
- [x] DS-04.2 `[COPY/LAYOUT]` Remove placeholder `#` sidebar links and fixed active state; use nested-aware route matching, visible focus rings, semantic WorkflowCard buttons, keyboard-reachable workspace actions, and a 44px-minimum shared input target.
- [x] DS-04.3 `[DEFECT]` Replace duplicate scrollbar IDs with a data attribute and CSS attribute selector; WorkflowCard actions now reveal on keyboard focus and the main card action is a semantic button.
- [ ] DS-04.4 `[COPY/LAYOUT]` Meet 44px touch targets on interactive controls.
- **Progress:** Shared inputs, sidebar route/workspace items, workflow/workspace action triggers and menu items, landing navigation/scene controls, and shell sidebar trigger now meet a 44px minimum; remaining interactive controls still need a full inventory.
- **Validation:** keyboard/a11y review, `git grep -n "hide-scrollbar" -- apps/web`, `pnpm lint`, `pnpm test`.

#### Batch DS-05 — Typography and charts
- **Priority:** P2. **Depends:** DS-01. **Owner:** ui-ux-designer. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-203:9]` 227 sub-12px text usages; `[T-203:14] shell-header.tsx:24-58`, `DashboardChart.tsx:16-18,52,80-135`, `status-indicator.tsx:16-23,54-69`; `[T-203:19] DashboardChart.tsx:16-18,52,72,148,152` raw hex, 800px min width, 9px legend, no sr-only table; `context/DESIGN_RULES.md:62-66`.
- [ ] DS-05.1 `[COPY/LAYOUT]` Raise sub-12px text to a readable scale; use Geist Sans/Inter headings and Geist Mono for data/logs.
- **Progress:** Dashboard chart/legend, status indicators, workflow cards, sidebar/navigation, auth, and migrated landing controls now use 12px minimum text; the original 227-file/usage audit still needs a full scan and remaining migration.
- [x] DS-05.2 `[CORRECTION]` DashboardChart now uses semantic foreground/success/destructive/border tokens, a 480px responsive minimum, and a 12px legend.
- [x] DS-05.3 `[CORRECTION]` DashboardChart exposes an accessible screen-reader-only table of daily totals, successes, and failures; chart signals use semantic low-chroma tokens.
- **Validation:** `git grep -n -E "text-\[(9|10|11)px\]" -- apps/web` → 0, a11y review, `pnpm lint`.

#### Batch DS-06 — Route boundaries and metadata
- **Priority:** P1. **Depends:** DS-01. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-203:21]` no `error.tsx`, `loading.tsx`, or `not-found.tsx` under `apps/web/app/**`; `[T-203:39]` create-next-app metadata at `app/layout.tsx:25-28`.
- [ ] DS-06.1 `[FEATURE]` Add route error, loading, and not-found boundaries with actionable copy and retry/navigation actions.
- [x] DS-06.2 `[COPY/LAYOUT]` Replace create-next-app title/description with Clarity Make product metadata.
- [ ] DS-06.3 `[RESOURCE]` Keep boundary transitions reduced-motion aware (DS-03.2).
- **Validation:** `pnpm build`, focused web route tests, `pnpm lint`.

#### Batch DS-07 — Copy, microcopy, and layout polish
- **Priority:** P1. **Depends:** DS-01, FE-05, FE-06. **Owner:** ui-ux-designer. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-203:20] AuthForm.tsx:56,95,114-115`, `nav-user.tsx:57,90-112`, `NavigationOverlay.tsx:57-89`, `team-switcher.tsx:48,76`, `shell-header.tsx:21,36-59`; `[T-203:35]` breadcrumb UUIDs, sub-44px targets, inert controls; `[T-201:17]` inert landing CTAs.
- [ ] DS-07.1 `[COPY/LAYOUT]` Rewrite auth/user/menu/navigation microcopy to name the action and outcome; no ambiguous labels.
- **Progress:** Auth screen now exposes only the implemented GitHub OAuth action, removes dead registration/legal links and unsupported encryption claims, and describes the actual redirect flow (T-324). Account menu now links to real settings and logout actions; user identity labels use actual profile data. Landing Get started now routes to `/auth`, mobile navigation exposes accessible expanded/controls state and Escape handling, and breadcrumb IDs are represented by resource labels (T-325). Remaining menu/navigation copy still needs a complete review.
- [x] DS-07.2 `[COPY/LAYOUT]` Replace UUID/opaque breadcrumb segments with Workspace/Execution/Details labels; preserve full IDs in the title attribute.
- [ ] DS-07.3 `[COPY/LAYOUT]` Polish landing and shell layouts for visual hierarchy, consistent spacing, and responsive states (desktop/tablet/mobile).
- [ ] DS-07.4 `[VERIFY]` Copy review and screenshots recorded for sign-off; no new inert controls.
- **Validation:** visual/copy review, `pnpm lint`, `pnpm build`.

### PHASE 4 — Database (P0/P1; D-17, reviewed backward-compatible migrations only)

#### Batch DB-01 — Migration lifecycle and safety gate
- **Priority:** P0. **Depends:** G0. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** architect.
- **Evidence:** `[T-202:14] packages/db/package.json:13-19`, `drizzle.config.ts:5-14`, `migrate.ts:7-20`, `src/migrations/meta/_journal.json:4-19`; `[T-204:33]` no authoritative deploy-time migration step; `[T-202:37]` duplicate lockfile.
- [ ] DB-01.1 `[CORRECTION]` One authoritative migrate command and deploy-time migration step; journal/SQL presence check in CI.
- [ ] DB-01.2 `[RESOURCE]` No destructive DB operations in PR CI; forward-fix rollback policy documented (T-204:33).
- [ ] DB-01.3 `[VERIFY]` Every new migration is backward compatible with the previous application version; no table/data loss.
- **Validation:** migration dry-run against a disposable DB, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch DB-02 — Restore dropped uniqueness safely
- **Priority:** P0. **Depends:** DB-01. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** architect.
- **Evidence:** `[T-202:38] packages/db/src/migrations/0001_awesome_nuke.sql:1` — `ALTER TABLE "deployed_workflows" DROP CONSTRAINT "deployed_workflows_workflow_id_unique";` with no replacement.
- [ ] DB-02.1 `[DEFECT]` Add a reviewed forward migration that detects duplicates, quarantines/backfills safely, then restores a unique constraint on `workflow_id` or its approved replacement key.
- [ ] DB-02.2 `[VERIFY]` Prove the migration is idempotent and preserves valid rows; no destructive `DELETE` without owner approval.
- **Validation:** migration dry-run with duplicate fixture, `pnpm test`, `pnpm check-types`.

#### Batch DB-03 — Hot-path indexes
- **Priority:** P1. **Depends:** PF-01 (EXPLAIN baselines). **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** performance + architect.
- **Evidence:** `[T-202:38]` hot predicates lack composite indexes; `[T-206:16] execution.repository.ts:33-42,146-167`, `execution.logs.repository.ts:27-41`; `[T-206:26]` EXPLAIN not run.
- [ ] DB-03.1 `[RESOURCE]` Add composite and single-column indexes derived from captured query plans; no speculative indexes.
- [ ] DB-03.2 `[VERIFY]` Before/after `EXPLAIN ANALYZE` recorded for execution/log lookups.
- **Validation:** DB plan artifact plus `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch DB-04 — Workspace owner FK
- **Priority:** P1. **Depends:** DB-01. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** architect.
- **Evidence:** `[T-202:38] packages/db/src/schemas/workspaceSchema.ts:7` — `workspaces.user_id` has no FK; Supabase `auth.users` assumed.
- [ ] DB-04.1 `[DEFECT]` Add FK to the confirmed users table with orphan detection, backfill/quarantine policy, and rollback-safe migration.
- [ ] DB-04.2 `[VERIFY]` Confirm remote auth-users contract with the owner; do not guess the target table.
- **Validation:** migration dry-run, `pnpm test`, `pnpm check-types`.

#### Batch DB-05 — Versioned deployment graphs
- **Priority:** P1. **Depends:** RT-01 (ADR), RT-03 (schemas), DB-01. **Owner:** coder. **Reviewer:** architect. **Sign-off:** architect.
- **Evidence:** `[T-207:40]` version deployment payloads; `[T-202:14] deployedWorkflows.ts:5-27`; `[T-207:15] apps/api/src/schemas/deployment.ts:6-16`.
- [ ] DB-05.1 `[FEATURE]` Persist deployment graph schema version with the snapshot; migrate or reject older versions explicitly.
- [ ] DB-05.2 `[VERIFY]` Existing deployments remain executable after the migration (compatibility test).
- **Validation:** `pnpm exec vitest run apps/api/tests/deployment-payload-validation.test.ts`, `pnpm test`, `pnpm check-types`.

#### Batch DB-06 — Vault IV/tag storage review
- **Priority:** P1. **Depends:** DB-01, SC-03. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-207:21] packages/db/src/schemas/vaultSecrets.ts:12-13` (`iv`, `tag` non-null text) — flagged in the persistence/architecture review; `[T-202:14] workflowSettingsSchema.ts:1` empty.
- [ ] DB-06.1 `[VERIFY]` Confirm encoding/length compatibility of stored `iv`/`tag` values with the active AES-GCM implementation before any schema change; no ciphertext rewrite without backup.
- [ ] DB-06.2 `[CORRECTION]` Normalize or document the storage contract with a reviewed migration; give the empty `workflowSettingsSchema.ts` a defined schema or remove it.
- **Validation:** AES-GCM round-trip suites, migration dry-run, `pnpm test`, `pnpm check-types`.

#### Batch DB-07 — Transactional execution order
- **Priority:** P1. **Depends:** RT-02, DB-01. **Owner:** coder. **Reviewer:** architect. **Sign-off:** architect.
- **Evidence:** `[T-207:21] apps/api/src/engine/services/executionLogger.ts:5,25-26` module-level `executionOrderMap`; `[T-206:15]` same map never deleted; `[T-202:14] repository/deployed.workflow.repository.ts:47-76`.
- [ ] DB-07.1 `[DEFECT]` Derive execution order transactionally per run instead of process-local mutable state.
- [ ] DB-07.2 `[RESOURCE]` Bound/remove the per-run map; no leak across runs (PF-03).
- **Validation:** `pnpm exec vitest run --project api`, `pnpm test`, `pnpm check-types`.

### PHASE 5 — Infrastructure and deployment (P0/P1; D-09/D-10)

#### Batch IF-01 — Scripts, env example, repo hygiene
- **Priority:** P0. **Depends:** G0. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** foundation.
- **Evidence:** `[T-202:31-32] package.json:11,13` wrong `start:api` path and `node node`; `[T-202:33]` README lacks install/env/validation/deploy commands and no `.env.example`; `[T-204:40]` tracked `packages/shared/.env.local`, duplicate lockfile; `[T-200:37]` empty `tooling/*` dirs and `packages/eslint-config` exports missing `base.js`/`next.js`.
- [ ] IF-01.1 `[DEFECT]` Repair `start:api` to `dist/index.js` and fix the root `start` chain.
- [ ] IF-01.2 `[FEATURE]` Add root `.env.example` covering every referenced env var (`NEXT_PUBLIC_SUPABASE_*`, `NEXT_PUBLIC_API_ENDPOINT`, `VAULT_SECRET`, `DATABASE_URL`, `ENCRYPTION_KEY`, `PORT`, CORS origin per SC-05.1) and document install/validate/deploy steps in README.
- [ ] IF-01.3 `[CORRECTION]` Stop tracking `packages/shared/.env.local` without reading or echoing its contents; remove stale `apps/api/package-lock.json`.
- [ ] IF-01.4 `[VERIFY]` All scripts resolve to emitted files after `pnpm build`.
- [ ] IF-01.5 `[CORRECTION]` Define or remove empty `tooling/*` directories and add/repair `packages/eslint-config` `base.js` and `next.js` exports so `pnpm lint` resolves every declared config; no dangling manifest references.
- **Acceptance:** every declared script and ESLint export resolves; no empty declared tooling dirs remain; no new suppressions.
- **Validation:** `pnpm build`, `pnpm test`, `pnpm check-types`, `pnpm lint`, script smoke run with placeholder env.

#### Batch IF-02 — CI gates and permissions
- **Priority:** P0. **Depends:** SC/G0, RT-08 coordination. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-204:13] .github/workflows/ci.yml:3-44` main-only, floating action tags, no `permissions`; `[T-202:34]` `pnpm install` without `--frozen-lockfile`; `[T-202:35-36]` `ignoreBuildErrors` and no lint scripts for API/SDK/runtime/db; `[T-202:23]` warnings tolerated.
- [ ] IF-02.1 `[CORRECTION]` Use `--frozen-lockfile`, pin actions, add least-privilege `permissions` and `concurrency`, and validate PRs beyond `main`.
- [ ] IF-02.2 `[CORRECTION]` Restore a real build gate (remove `ignoreBuildErrors`); add lint/check-type scripts where missing.
- [ ] IF-02.3 `[RESOURCE]` Keep 217-warning baseline visible; do not add suppressions or `--max-warnings 0` trickery to fake a clean run.
- [ ] IF-02.4 `[VERIFY]` Validate/artifact/container jobs separated; no deploy job without approval.
- **Validation:** CI run of `pnpm test`, `pnpm check-types`, `pnpm lint`, `pnpm build`; YAML parse.

#### Batch IF-03 — Health and readiness endpoints
- **Priority:** P0. **Depends:** SC-07. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-204:36]` requires `/healthz` and `/readyz`; current root route only at `apps/api/src/index.ts:60-61`.
- [ ] IF-03.1 `[FEATURE]` Add unauthenticated liveness (`/healthz`) and readiness (`/readyz`, dependency-aware) endpoints with structured responses.
- [ ] IF-03.2 `[VERIFY]` Container healthchecks consume these routes (IF-04); no secrets in responses.
- **Validation:** focused API route tests, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch IF-04 — Container-first artifacts
- **Priority:** P0. **Depends:** IF-01, IF-03. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** security + foundation.
- **Evidence:** `[T-204:14-15]` tracked-file query returned only `.github/workflows/ci.yml`; no Dockerfile/Compose/deploy job; `packages/client/src/deployments.ts:1` empty; `packages/runtime/package.json:5-16` has no `bin`/`files`/CLI; `[T-204:31]` pinned images, non-root user, healthchecks, volumes, limits.
- [ ] IF-04.1 `[FEATURE]` Add production Dockerfile for API+runtime and local Compose for Postgres/API/web with pinned images, non-root user, named volumes, resource limits, healthchecks, and no exposed production DB port.
- [ ] IF-04.2 `[VERIFY]` Install dependencies (including `isolated-vm` exact `5.0.4` native addon) on a matching Node ABI; bundle-only artifacts without installed deps are not deployable (ledger T-136 residual).
- [ ] IF-04.3 `[VERIFY]` Do not expose real secrets in Compose; env-driven configuration only.
- **Validation:** `docker build` and `docker compose config` (tools unavailable to read-only audits — must be run under lease), `pnpm build`, `pnpm test`.
- **Status:** `[VERIFY]` Docker commands were not run in T-204; no claim of a working image until executed.

#### Batch IF-05 — Release, rollback, and backups
- **Priority:** P1. **Depends:** IF-02, IF-04, DB-01. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** security + foundation.
- **Evidence:** `[T-204:9]` no release path or backup/restore; `[T-204:34-36]` tag-gated release, semver/checksums/immutable tags, redeploy-previous rollback; `[T-204:33]` deploy-time migrations and forward-fix policy.
- [ ] IF-05.1 `[FEATURE]` Tag-gated release pipeline with semver tags, checksums, immutable image tags, and recorded approval.
- [ ] IF-05.2 `[FEATURE]` `pg_dump`/`pg_restore` backup and restore scripts plus redeploy-previous rollback runbook.
- [ ] IF-05.3 `[VERIFY]` Restore drill recorded on disposable data; no destructive DB operation in PR CI.
- **Validation:** dry-run in a non-production target; no real credentials used.

#### Batch IF-06 — Observability and structured logging rollout
- **Priority:** P1. **Depends:** SC-07, IF-03. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-204:17] packages/shared/src/utils/logger.ts:66-99`; `[T-206:14] logger.ts:48-64,81-99,133-141`; `[T-205:19]` raw logging bypasses; `[T-204:36]` env-driven CORS allowlist.
- [ ] IF-06.1 `[CORRECTION]` Complete migration of raw logs to the redacting logger across API/runtime (SC-07 covers blockers).
- [ ] IF-06.2 `[FEATURE]` Emit structured request/execution context suitable for health, metrics, and trace inspection (`context/NEURON_ENGINE.md:365-381`).
- [ ] IF-06.3 `[VERIFY]` No secret values in emitted logs; redaction tests pass.
- **Validation:** redaction suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch IF-07 — Dev auth adapter
- **Priority:** P0. **Depends:** none. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-204:32]` root `.env.example` and dev auth adapter behind env flag (D-10); `[T-207:19] routes/auth.routes.ts:1-5` empty router.
- [ ] IF-07.1 `[FEATURE]` Implement a dev-only auth adapter gated by an env flag; production Supabase behavior unchanged.
- [ ] IF-07.2 `[VERIFY]` Test that the adapter cannot be enabled by production configuration; no hardcoded credentials.
- [ ] IF-07.3 `[VERIFY]` FE-05 routing works in dev and production modes.
- **Validation:** focused auth suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch IF-08 — Controller typing, unreachable branch, and stale ADR details
- **Priority:** P0. **Depends:** G0, IF-02 (gate consistency). **Owner:** foundation (controller/web config). **Reviewer:** reviewer. **Sign-off:** architect.
- **Evidence:** `[T-200:42] apps/api/src/controllers/workflow.controllers.ts:7` `@ts-ignore` in import; `[T-200:42] workflow.controllers.ts:295-306` unreachable 404 branch after catch-all error return; `[T-200:42]` stale ADR details; `[T-200:42] apps/web/tsconfig.json:10-11` `strict: false`.
- [ ] IF-08.1 `[CORRECTION]` Remove the `@ts-ignore` by restoring a typed DB import/export contract; no `any` widening or suppression replaces it.
- [ ] IF-08.2 `[CORRECTION]` Delete or reorder the unreachable 404 branch so authorization/not-found errors are observable; add a negative controller/route test.
- [ ] IF-08.3 `[CORRECTION]` Restore `strict: true` in `apps/web/tsconfig.json`; fix surfaced errors without weakening `noEmit`, `ignoreBuildErrors` (IF-02.2), or lint rules.
- [ ] IF-08.4 `[CORRECTION]` Reconcile stale ADR details with current architecture decisions; record the corrected ADR references/owner in the ledger under this task's evidence.
- **Acceptance:** no `@ts-ignore` remains in `workflow.controllers.ts`; 404 path is reachable and tested; web strict typing is enabled; stale ADR details are corrected or explicitly superseded with an approved reference; no requirement is weakened to make checks pass.
- **Verification:** `git grep -n "@ts-ignore" -- apps/api/src/controllers/workflow.controllers.ts` → 0; targeted API controller/route suite; `pnpm --filter backend check-types`; `pnpm --filter frontend check-types`; `pnpm check-types`; `pnpm lint`; `pnpm build`; `git diff -- apps/web/tsconfig.json` after build restore.

### PHASE 6 — Performance and resource discipline (P0/P1/P2; D-15)

#### Batch PF-01 — Measurement baselines
- **Priority:** P0. **Depends:** G0. **Owner:** performance. **Reviewer:** reviewer. **Sign-off:** performance.
- **Evidence:** `[T-206:26]` `next build`, DB `EXPLAIN ANALYZE`, browser traces, and load tests not run; `[T-206:22]` host Linux/4 CPUs/7.6 GiB, Node v20.19.5, pnpm 9.0.0, ~7× timing variance.
- [ ] PF-01.1 `[VERIFY]` Capture bundle analyzer output, DB plans, browser render traces, and bounded load results before optimization; record commands and artifacts.
- [ ] PF-01.2 `[VERIFY]` State noise band (~7× on this host) so sub-band deltas are not claimed as improvements.
- **Validation:** measurement artifacts reviewed by performance; no source edits in this batch.

#### Batch PF-02 — Log and event amplification
- **Priority:** P0. **Depends:** RT-02, PF-01. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** performance + security.
- **Evidence:** `[T-206:24]` 20-node chain produced `console.log=103`, `console.dir=43`, `sink.emit=40` (≈7.3 console calls and 2 events per node); `[T-206:25]` 25,781-byte debug payload at 0.793–0.973 ms/call over 200 calls; `[T-206:14] packages/shared/src/utils/logger.ts:48-64,81-99,133-141` unconditional recursive redaction and `console.dir({depth:null})`.
- [ ] PF-02.1 `[RESOURCE]` Remove console calls from hot execution paths; route through level-gated logger.
- [ ] PF-02.2 `[RESOURCE]` Bound redaction depth/payload size; no full execution arrays logged (`T-202:40`).
- [ ] PF-02.3 `[RESOURCE]` Reduce per-node realtime events to the minimum observable contract; add count assertions with frozen wire strings.
- [ ] PF-02.4 `[VERIFY]` Before/after measurements recorded; no redaction bypass that leaks secrets (SC-07).
- **Validation:** characterization counts, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch PF-03 — Unbounded maps, queues, fan-out
- **Priority:** P1. **Depends:** RT-05, DB-07. **Owner:** coder. **Reviewer:** architect. **Sign-off:** architect + performance.
- **Evidence:** `[T-206:15] apps/api/src/engine/services/executionLogger.ts:5,25-26`; `[T-206:35]` semaphore waiter queue; `[T-206:13]` `Promise.all` fan-out; `[T-103a]` accepted residual: semaphore waiter queue unbounded upstream of API rate limit.
- [ ] PF-03.1 `[RESOURCE]` Bound or remove `executionOrderMap`, waiter queues, and fan-out with documented limits and backpressure.
- [ ] PF-03.2 `[VERIFY]` Load test proves bounded memory/queue depth; no silent drops.
- **Validation:** load artifact, `pnpm test`, `pnpm check-types`.

#### Batch PF-04 — Landing render and state updates
- **Priority:** P1. **Depends:** FE-08, DS-03. **Owner:** ui-ux-designer. **Reviewer:** reviewer. **Sign-off:** performance + ui-ux-designer.
- **Evidence:** `[T-206:17] app/page.tsx:15-50`, `useSceneRuntime.tsx:38-69,126-141`, `SceneView.tsx:64-75`, `background-floating-particles.tsx:24-42,52-99`, `background.tsx:20-32,53-80`; `[T-206:36]` all scenes mounted, rAF state updates, mousemove state per event, 40 infinite particles, full-viewport `feTurbulence`, two priority images.
- [ ] PF-04.1 `[RESOURCE]` Mount only visible scenes; move rAF/mousemove work off React state or throttle with measurable bounds.
- [ ] PF-04.2 `[RESOURCE]` Bound particle count/filter cost; justify priority images.
- [ ] PF-04.3 `[VERIFY]` Browser trace shows no per-frame state-driven rerender cascade; reduced-motion path avoids animation work (DS-03.2).
- **Validation:** browser trace artifact, `pnpm test`, visual sign-off.

#### Batch PF-05 — Bundle deduplication
- **Priority:** P1. **Depends:** PF-01. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** performance.
- **Evidence:** `[T-206:19] apps/web/package.json:50,62-66,75` (`reactflow` + `@xyflow/react`, `framer-motion` + `motion`, `lodash` + `lodash.debounce`); `[T-200:25]` `@xyflow/react` has no source usages, `motion` zero imports vs 19 `framer-motion`; `[T-143]`.
- [ ] PF-05.1 `[RESOURCE]` Keep one library per family; update imports and remove unused dependencies without behavior change.
- [ ] PF-05.2 `[VERIFY]` Bundle analyzer shows reduced duplication; `pnpm build` and visual smoke pass.
- **Validation:** `pnpm build`, `pnpm test`, `pnpm check-types`, `pnpm lint`, analyzer artifact.

#### Batch PF-06 — Request/resource limits
- **Priority:** P1. **Depends:** SC-05. **Owner:** foundation. **Reviewer:** reviewer. **Sign-off:** security + performance.
- **Evidence:** `[T-206:18] apps/api/src/index.ts:24` no JSON body limit, `execution.route.ts:24` no auth rate limit, `:34,42` public rate limit; `[T-206:18]` bounded isolate at `node-transform/execution.ts:6-8,39-92,102-117`.
- [ ] PF-06.1 `[RESOURCE]` Enforce JSON body limit (SC-05.2) and authenticated execution rate limit (SC-05.3) with documented values.
- [ ] PF-06.2 `[VERIFY]` Resource-exhaustion verdict recorded by security; multi-instance shared limiter decision explicitly accepted or implemented (D-11 residual).
- **Validation:** focused API limit tests, `pnpm test`, `pnpm check-types`.

#### Gate G6 — Performance sign-off
- **Priority:** P1. **Depends:** PF-01..PF-06. **Owner:** performance. **Reviewer:** reviewer. **Sign-off:** performance.
- [ ] G6.1 Written sign-off for changes to runtime loop, log/realtime sink, execution repositories, landing scene/background, and dependency/bundle paths (T-206:29).

### PHASE 7 — Features and completeness (P1/P2/P3; D-14)

#### Batch FT-01 — Portable deployment, export, runtime package
- **Priority:** P1. **Depends:** RT-03, RT-05, DB-05, IF-04. **Owner:** coder. **Reviewer:** architect. **Sign-off:** architect.
- **Evidence:** `[T-202:39]` portable deployment/export unimplemented vs `context/NEURON_ENGINE.md:256-309`; `[T-202:16]` `packages/client/src/deployments.ts` empty and unexported, `packages/runtime/package.json:1-21` has no `bin`/`files`/CLI; `[T-200:36]` `base.ts` and `node.contract.ts` empty.
- [ ] FT-01.1 `[FEATURE]` Implement workflow export with execution definitions, node config, orchestration structure, and deployment metadata.
- [ ] FT-01.2 `[FEATURE]` Make the runtime package independently installable/executable with a documented CLI/entrypoint; fill or remove empty contract files.
- [ ] FT-01.3 `[VERIFY]` Exported workflow executes in a clean container without the editor (D-09).
- **Validation:** export/execute round-trip test, `pnpm build`, `pnpm test`, `pnpm check-types`.

#### Batch FT-02 — Missing routes, panels, and navigator
- **Priority:** P1. **Depends:** FE-05, FE-02. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `[T-201:13]` missing `/sign-in` and `/auth/auth-code-error`; D-07/D-08; `[T-200:36]` empty node contract file; `[T-203:21]` missing route boundaries (DS-06).
- [ ] FT-02.1 `[FEATURE]` Complete redirect/error routes and Graph Navigator registration; Library button opens it (D-08).
- [ ] FT-02.2 `[FEATURE]` Define and export the node contract consumed by client/editor/runtime.
- [ ] FT-02.3 `[VERIFY]` Every navigable destination resolves to a real page with a defined empty state.
- **Validation:** route smoke tests, `pnpm build`, `pnpm test`.

#### Batch FT-03 — Integrations and vault feature completion
- **Priority:** P1. **Depends:** FE-06, SC-03, IF-07. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** security.
- **Evidence:** `[T-201:14-15]` mock connections, no-op controls, hardcoded secret, empty delete dialog; `context/NEURON_ENGINE.md:334-347` requires isolated credential management and request validation.
- [ ] FT-03.1 `[FEATURE]` Implement real connect/disconnect/revoke flows with server-side credential storage and validation.
- [ ] FT-03.2 `[FEATURE]` Implement secret create/rotate/reveal/delete lifecycle with re-auth and audit events (SC-03).
- [ ] FT-03.3 `[VERIFY]` No credential appears in client source, URLs, or logs.
- **Validation:** focused API/web suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch FT-04 — Execution policies promised by the UI
- **Priority:** P1. **Depends:** RT-06, RT-05. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** architect + ui-ux-designer.
- **Evidence:** `[T-207:22]` UI-visible cache/rateLimit/concurrency/detach/logging fields not enforced by `executionPolicy.ts:4-20`; `context/NEURON_ENGINE.md:385-396`.
- [ ] FT-04.1 `[FEATURE]` Expose only implemented policies in node configuration; bind controls to real runtime behavior.
- [ ] FT-04.2 `[VERIFY]` Each exposed control has a test proving its effect; stale controls removed (RT-06.2).
- **Validation:** focused web/runtime suites, `pnpm test`, `pnpm check-types`.

#### Batch FT-05 — Deployment history and observability UI
- **Priority:** P2. **Depends:** DB-05, IF-03, IF-06. **Owner:** coder. **Reviewer:** reviewer. **Sign-off:** ui-ux-designer.
- **Evidence:** `context/NEURON_ENGINE.md:365-381` requires execution tracing/timelines/analytics; `[T-203:19]` charts lack accessible tables; `[T-201:23]` dashboard currently mock data.
- [ ] FT-05.1 `[FEATURE]` Add deployment version history with visible version identifiers and rollback action backed by approved semantics.
- [ ] FT-05.2 `[FEATURE]` Add trace/log inspection surfaces backed by real execution data with accessible tables (DS-05.3).
- [ ] FT-05.3 `[VERIFY]` No mock data in production views (FE-07.1).
- **Progress:** Removed placeholder dashboard operator/region/CPU telemetry and mock sidebar teams/projects; dashboard summaries now use API metrics and recent execution records (T-322/T-323). A full production-view mock-data scan is still required.
- **Validation:** focused web suites, `pnpm test`, `pnpm check-types`, `pnpm lint`.

#### Batch FT-06 — Additional first-class feature opportunities (D-14)
- **Priority:** P2. **Depends:** named per item. **Owner:** architect (triage) → coder. **Reviewer:** reviewer. **Sign-off:** architect.
- [ ] FT-06.1 `[FEATURE]` Workflow templates/library beyond the current panel, only after FE-02.4 proves the navigator works.
- [ ] FT-06.2 `[FEATURE]` Execution comparison/diff across runs, only after DB-03 indexes and FT-05.2 traces exist.
- [ ] FT-06.3 `[FEATURE]` Copyable cURL/CLI invocation for public deployments, only after SC-02 controls and FT-01 export are complete.
- [ ] FT-06.4 `[DECISION]` Each item must close a verified gap and be approved before implementation; do not add speculative features.

#### Batch FT-07 — Explicitly deferred (P3)
- **Priority:** P3. **Depends:** deployment-target approval (T-204:40). **Owner:** coordinator. **Reviewer:** none yet. **Sign-off:** user.
- [ ] FT-07.1 `[DECISION]` Kubernetes/Helm and registry publish (D-09) — deferred until a target is approved.
- [ ] FT-07.2 `[DECISION]` Redis/shared rate-limit store, tunnel tooling, SBOM/signing as release blockers — not adopted by T-204 recommendations.
- [ ] FT-07.3 `[VERIFY]` Revisit Node 20 / Vitest 5 engine mismatch and the 7 moderate + 2 low production advisories (ledger T-149 residual) when a dedicated lease is granted.

### PHASE 8 — Verification and handoff (gate)

#### Batch VR-01 — Full validation
- **Priority:** P0. **Depends:** G0, G6 (all phase gates). **Owner:** coordinator. **Reviewer:** reviewer. **Sign-off:** architect + security + ui-ux-designer.
- [ ] VR-01.1 Run `pnpm test`, `pnpm check-types`, `pnpm lint`, `pnpm build` and record exact outcomes; restore `apps/web/tsconfig.json` after build.
- [ ] VR-01.2 Run every focused command and boundary grep in §6; record baseline-to-final deltas (25→0 web→DB, 27→0 raw-hex files, 1,420→0 color utilities, 227→0 sub-12px, 122→0 fast motion, 0→present reduced-motion).
- [ ] VR-01.3 No test skipped, no warning/rule suppressed, no `ignoreBuildErrors` relaxation, no `any` widening to silence checks.

#### Batch VR-02 — Sign-offs and governance
- **Priority:** P0. **Depends:** G0, G6 (all phase gates), VR-01. **Owner:** coordinator. **Reviewer:** reviewer. **Sign-off:** security, architect, ui-ux-designer, performance, foundation as applicable.
- [ ] VR-02.1 Security sign-off replaces T-205 `BLOCKED-WITH-REASONS`; architect sign-off replaces T-207 `withheld`; UI/UX sign-off replaces T-203 `needs_review`.
- [ ] VR-02.2 Remaining accepted residuals recorded explicitly (in-memory limiter, key-name credential filtering, logger pattern gaps, native-prebuild integrity, Node/Vitest engine, remote RLS).
- [ ] VR-02.3 Coordinator updates `.agents/ledger.yaml` statuses, commits, and evidence; T-208 review record is persisted by the coordinator (the documenter does **not** write `.agents/reports/T-208.md`).

#### Batch VR-03 — Definition of done and commit expectations
- **Priority:** P0. **Depends:** G0, G6 (all phase gates), VR-01, VR-02. **Owner:** coordinator. **Reviewer:** reviewer. **Sign-off:** all above.
- [ ] VR-03.1 Each batch lands as one scoped commit with its task ID, evidence, reviewer approval, and sign-offs; ledger entry updated with exact command outcomes.
- [ ] VR-03.2 No source, config, test, or governance change is included in the T-208 documentation commit; only `TODO.md` is edited by this lease.
- [ ] VR-03.3 No push to remote and no release tag without explicit user authorization (`implementation-plan.md:69` remains in force).
- [ ] VR-03.4 Definition of done: all P0/P1 items closed or explicitly accepted, all four checks green, boundaries enforced in CI, measurable D-15 criteria attached, design/UX copy and layout reviewed, and human-readable backlog reconciled with the ledger.

---

## 8. Cross-cutting measurable acceptance (D-15)

| Area | Baseline (verified) | Acceptance assertion | Test/measurement |
|---|---|---|---|
| Timeout | 1 ms default; rejection at 11.73/2.09/1.34 ms with work still running (T-206:23) | Explicit policy; timer cleared; underlying work cancelled; no premature failure | Fake-timer runtime tests + 20-node characterization |
| Console volume | 103 `console.log` + 43 `console.dir` per 20-node run (T-206:24) | Zero console calls on hot path; level-gated logger only | Count assertions in characterization suite |
| Realtime events | 40 emits per 20-node run (T-206:24) | Minimum contract count with frozen wire strings; malformed events dropped | `realtime-wire-contract.test.ts` |
| Debug cost | 0.793–0.973 ms/call at 25,781 bytes (T-206:25) | Bounded redaction depth/size; no full arrays; before/after recorded | Benchmark artifact + redaction tests |
| Unbounded state | `executionOrderMap` never deleted; waiter queue unbounded (T-206:15,35) | Per-run state removed/bounded; load test shows bounded memory | Load artifact + API tests |
| React renders | Duplicate provider, double selection write, rAF/mousemove state (T-201:18-19, T-206:17) | One provider, one selection write, no per-frame state cascade | Render-count tests + browser trace |
| Timer/listener cleanup | Unused cleanup/unmounted writes (T-201:17, FE-03/FE-04) | No writes after teardown; all timers/listeners cleared | Fake-timer/unmount tests |
| Persistence | Undebounced Dexie write; autosave skipped when unsynced (T-201:20) | Debounced writes; autosave retries; no data loss | Fake-timer store tests |
| Design tokens | 27 raw-hex files, 1,420 color utilities, 227 sub-12px, 122 fast motion, 0 reduced-motion (T-203:24-26) | Zero in-scope violations; reduced-motion present; both themes usable | Boundary greps + visual/a11y review |
| Performance variance | ~7× timing variance on host (T-206:22) | Only deltas outside the noise band claimed as improvements | Measurement log |

---

## 9. Report coverage matrix

| Audit report | Mapped batches / items |
|---|---|
| `T-200-architecture-map.md` | RT-07 (`T-200:15` web→DB, `:16` shim/provider); RT-08 (`:23` forbidden imports); RT-02 (`:34` Date.now/console, `:35` Logic.Delay); RT-04 (`:16-17` registries); SC-08 (`:39` arbitrary realtime strings); FT-01 (`:36` empty client files); IF-01.5 (`:37` eslint-config/tooling); IF-02.2/IF-08 (`:42` stale gates, `@ts-ignore`, unreachable 404, strict typing, stale ADR details) |
| `T-201-frontend-defects.md` | FE-05 (`:12-13` auth/routes); FE-06 (`:14-15,24` integrations/vault/crypto); DS-04/FE-07 (`:16` navigation/sidebar); FE-08/DS-03 (`:17` landing); FE-02 (`:18-19` provider/selection/DnD); FE-03 (`:20` persistence); FE-04 (`:21-22` providers); FE-07/DS-05 (`:23-24` dashboard/tokens); SC-08 (`:25` realtime) |
| `T-202-backend-baseline.md` | §2 baseline (`:20-24`); IF-01 (`:31-33,37` scripts/README/lockfile); IF-02 (`:34-36` CI/gates); DB-01..DB-07 (`:14,38` schema/migrations/indexes/FK); RT-02/RT-05/PF-02 (`:40` timeout/fan-out/duplicate emits/logs); SC-05/SC-07 (`:41` CORS/errors/process); FT-01 (`:16,39` export/runtime) |
| `T-203-uiux-audit.md` | DS-01 (`:12,14,24-25,39` themes/tokens); DS-03 (`:13,26` motion/reduced-motion); DS-05 (`:14,19,27` typography/charts); DS-04 (`:15-17,35` sidebar/keyboard/IDs); DS-02 (`:18,27` radii/gaps); DS-06 (`:21` boundaries); DS-07 (`:20,35` copy/layout) |
| `T-204-foundation-audit.md` | IF-04 (`:14-16,31` container/Compose); IF-01 (`:16,32,40` env/dev auth/secrets); DB-01/IF-05 (`:33` migrate/backup/rollback); IF-02 (`:13,34` CI); IF-05 (`:34-36` release); IF-03/IF-06/SC-05 (`:36` health/logging/CORS); FT-07 (`:37` deferred posture) |
| `T-205-security-audit.md` | SC-01 (`:13` log IDOR); SC-02 (`:14,30` public execution/D-11); SC-03 (`:15` secret reveal); SC-04 (`:16` telemetry); SC-05 (`:17` CORS); SC-06 (`:18` auth/prefix); SC-07 (`:19,33` logging/process); G0 (`:26` blocked sign-off); VR-02.2 (`:36` residual risks) |
| `T-206-performance-audit.md` | PF-01 (`:22,26,29` baseline/sign-off); RT-02 (`:12,23` timeout); PF-02 (`:24-25,14` console/events/debug); PF-03/DB-07 (`:15,35` maps/queues/fan-out); DB-03 (`:16` DB plans); PF-04/FE-08 (`:17,36` landing); PF-05/IF-02 (`:19,37` bundle/build); PF-06/SC-05 (`:18` limits); §8 (all measurable acceptance) |
| `T-207-architecture-review.md` | RT-01 (`:34,44,47` ADRs/open questions); RT-02/RT-02.6 (`:14` mutable state/emits/clocks); RT-03 (`:15` any-types); RT-04 (`:16-17` duplicates/global registry/Logic.Delay); RT-05/RT-05.4 (`:18` fire-and-forget, `:14` awaited sink); RT-06/FT-04 (`:22` policy gap); RT-07 (`:19-20` API/web DTOs); DB-05/DB-06/DB-07 (`:21,40` versioning/vault/order); SC-07/RT-02 (`:23` errors/observability); VR-02 (`:31` withheld sign-off) |

---

## 10. Final guardrails

- Do not weaken a rule, suppress a failure, delete a test, or present an inferred behavior as observed to obtain a green check.
- Do not edit source, tests, config, manifests, or governance files as part of T-208; this lease is `TODO.md` only.
- Do not reformat unrelated documentation or duplicate the ledger's task state; link task IDs and evidence instead.
- Re-read this file after every material decision so priorities, dependencies, and sign-offs remain accurate.


## Runtime timeout and cancellation safety (RT-02.1)

The previous `runWithTimeout` raced a timer against executor work and returned immediately when the timer won. The underlying executor could therefore continue mutating external state while the runtime retried or began saga compensation. RT-02.1 now gives each attempt a child `AbortSignal` linked to workflow cancellation, aborts it on timeout/cancellation, waits for executor settlement before returning, and makes retry backoff abortable. Focused helper and NodeRunner tests cover timeout signaling, parent cancellation, late/non-cooperative settlement, and cancellation during backoff.

**Safety boundary:** an executor that ignores `AbortSignal` and never settles cannot be forcibly terminated by JavaScript. In that case the workflow intentionally remains pending and compensation does not start. **Validation (2026-12-01):** Node 22 validation passed: frozen-lockfile install, 321 tests across 50 files, 22/22 typecheck tasks, 22/22 build tasks, lint (0 errors; 217 warnings), and `git diff --check`. No live database integration was run.


## Tenant ownership and persistence corrective tranche (T-316)

A focused review of workflow/workspace persistence found that the API trusted a client-supplied workflow owner, workspace updates spread arbitrary request fields into the database update, and workflow assignment/creation did not verify workspace ownership. The repository now derives workflow ownership from the authenticated identity, allowlists workflow/workspace mutation fields, verifies workspace ownership in the same transaction as workflow creation/assignment, and filters nested workspace workflow results by owner. The graph replacement path also contained two consecutive inserts of the same node set; it now performs one insert per graph table. Vault listing now orders by the vault table's own creation timestamp. Raw database repository console logging was removed, and add-node failure handling no longer calls Express with an undefined status code.

**Regression coverage added:** session-derived workflow ownership, blank-name rejection, one graph insert per table, workspace ownership checks, workspace update field allowlisting, and vault ordering.

**Validation status (2026-12-01):** controller regression tests pass in the full suite (321/321); typecheck, lint, and production build pass. Database integration was not run because no test database credentials/environment were available. Existing database rows that may already reference another user's workspace require a separate data audit; read filtering now prevents those relationships from being exposed through the workspace listing.


## Repository build and test remediation (T-317)

A clean checkout exposed build/type/test defects that had not been caught by the previous CI status. The supported validation runtime is now pinned to Node 22 (the suite uses `Map.groupBy`; Node 20 fails runtime tests, while the current native `isolated-vm` dependency did not build in the attempted Node 24 environment). Turbo's default concurrency is bounded to two tasks to avoid memory exhaustion in the available build environment. CI uses Node 22 and explicit non-production build placeholders so the frontend can be built without production credentials.

Additional corrections include the missing shared client export and v1 barrel, Zod 4 ISO datetime schemas, compatible graph-node policy fields, delay-node schema and TypeScript configuration, runtime event-domain validation, persisted workflow-variable loading, recursive config resolution, and UI DTO type aliases. Regression tests were corrected where they asserted stale schema defaults, canceled queued work instead of active work, or assumed cross-package function reference identity.

**Verified commands (Node 22):** `pnpm install --frozen-lockfile`, `pnpm check-types` (22/22 tasks), `pnpm lint` (0 errors; 217 warnings), `pnpm test` (53 files / 331 tests passed), `pnpm build` (22/22 tasks), and `git diff --check`. Build-only environment values were placeholders; no production credentials were used. Live database integration and the existing cross-tenant workspace data audit remain outstanding.


## Execution and deployment tenant-boundary tranche (T-318)

Execution creation now verifies workflow ownership inside the same transaction as the insert, and verifies any supplied workflow version belongs to that workflow. Execution-log creation verifies the execution, workflow, and user all match before inserting. Execution history and log reads, updates, and deletes now apply ownership checks across the related workflow/execution records so legacy mismatched rows are not exposed or mutated.

Deployment creation now verifies that the authenticated user owns the target workflow inside a transaction and persists only an explicit field allowlist. Deployment lookup/list/update/delete paths filter out records whose stored owner does not match the owning workflow. Public deployment lookup also checks this relationship before returning an active deployment. The deployment payload schema now defaults an omitted private flag to true and requires a secret key for that default-private path; the previous behavior could create an unexecutable private deployment with no key. Deployment controller error responses no longer expose raw exception messages.

Focused regression coverage includes execution ownership and version ownership, execution-log ownership, deployment ownership and field allowlisting, private deployment defaulting, and safe controller status mapping. Final Node 22.23.5 validation passed: frozen-lockfile install; 22/22 typecheck tasks; lint with 0 errors and 217 warnings; 53 test files / 331 tests; 22/22 build tasks; and git diff --check. Build-time configuration used placeholders, not production credentials. Live database integration was not run.


**Validated source tree commit:** `1fc924f7e618084c64837e414afd315146fc8cf6` (Node 22.23.5; 53 test files / 331 tests; 22/22 typecheck and build tasks; lint 0 errors / 217 warnings).


## Vercel runtime and filtered-build correction (T-319)

The Vercel project was configured to use Node 22.x, matching the repository engine range and the supported native isolated-vm runtime. Its install command now runs the frozen workspace install with development dependencies retained, and its build command runs the frontend Turbo filter without performing a second production-only install. This prevents the second install from removing root build tooling such as dotenv.

The frontend package graph also had a missing workspace edge: packages/nodes imports @neuron/node-delay/server but did not declare @neuron/node-delay as a dependency. The dependency is now declared in packages/nodes/package.json and pnpm-lock.yaml, so Turbo builds node-delay before nodes in filtered builds.

**Local verification:** pnpm install --frozen-lockfile passed; pnpm run build --filter=frontend passed with 19/19 tasks, including @neuron/node-delay and @neuron/nodes. The full repository build previously passed with 22/22 tasks. The Vercel preview is READY: https://clarity-2prbjgo62-muhammad-ahmads-projects-1f75370b.vercel.app. It built with Node 22, frozen-lockfile install, and the frontend Turbo filter; Next.js compiled and generated 13/13 static pages.


## CI clean-checkout build ordering (T-320)

The clean GitHub Actions checkout exposed that package consumers require generated workspace declaration outputs before typechecking. CI now builds the workspace packages first, then runs typecheck, lint, and tests. The build step uses the same non-production placeholder configuration used by local/preview builds. GitHub Actions run 46940790603 completed successfully after this ordering change.


## Tenant-integrity audit and repository hardening (T-321)

Schema review found that parent IDs and tenant IDs are often protected by independent foreign keys rather than tenant-consistent composite constraints. This affects workspace/workflow assignment, execution/workflow ownership, execution/workflow-version pairing, execution-log tuples, and deployment/workflow ownership. Workspace owner IDs also lack a foreign key to `auth.users`. Global-variable keys are not unique per workflow, so concurrent delete-and-reinsert saves can race and duplicate keys are not prevented by the schema.

A read-only audit is now available:

```sh
pnpm --filter @neuron/db db:audit-tenant-integrity
```

The audit runs inside a PostgreSQL READ ONLY transaction, has a statement timeout, returns counts and bounded samples, and never repairs data. It checks all of the relationships above and duplicate global-variable keys. It must be run against a real target database before designing or applying tenant-composite constraints. No schema migration or data repair has been applied.

Execution repository list, update, delete, metrics, and recent-execution paths now verify that the linked workflow belongs to the requesting user, rather than relying only on the execution row's user_id. Workflow-scoped list and update operations also constrain the workflow ID.

**Outstanding:** run the audit against a disposable/representative PostgreSQL database; review findings; design non-destructive remediation; then add composite constraints and repository tests. CI verification is pending.

An additional execution-log update bypass was closed: updates now require the authenticated user and workflow IDs, verify the linked execution/workflow/owner tuple, and complete persistence authorization before realtime events are broadcast.

Global-variable replacement is now serialized per workflow with a PostgreSQL transaction-scoped advisory lock. Duplicate keys in a replacement payload are rejected before any delete occurs. Focused tests cover lock-before-delete ordering, duplicate rejection, and empty replacement. A database unique constraint remains deferred until the audit confirms legacy duplicate state.

**CI validation:** GitHub Actions run [#47088746294](https://github.com/the-mindful-dude/clarity-make/actions/runs/47088746294) passed build, typecheck, lint, and test on code commit `917e3f09821151482ce6e2fabadeed08d88b5009`. The suite reported 54 test files and 336 passing tests. The database audit itself remains unrun pending a database connection.

## Runtime input and graph identity hardening (2026-12-03)

The runtime config resolver now drops prototype-sensitive keys (`__proto__`, `constructor`, and `prototype`) while recursively copying user-authored configuration. The unused shallow `validateConfig` helper and its misleading schema-validation comments were removed; the actual resolver remains shape-preserving for ordinary nested objects and arrays. Regression coverage checks nested objects, arrays, ordinary values, and absence of prototype pollution.

Deployment payload validation now rejects duplicate node IDs and prototype-sensitive node IDs before persistence. Runtime graph initialization independently rejects duplicate and reserved IDs so callers that bypass the HTTP deployment schema receive the same protection. API-schema and runtime characterization regressions cover these invalid graph cases.

**Validation status (2026-12-03):** Changes are committed on `refactor/module-boundaries-cleanup`. Focused and full test/typecheck/lint/build commands have not yet been executed against this tranche. GitHub Actions CI run 47093546330 was observed in progress on commit `45dfee5a7a7cf06dc8c968056a4dd1d2c13ffdd1`; its final result must be checked before treating the branch as validated.
