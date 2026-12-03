# T-321 — Tenant integrity audit and repository boundary review

## Scope

Continue the post-T-320 persistence review without assuming access to a production database. Inspect the Drizzle schema, migration history, and tenant-sensitive repositories. Avoid destructive data repair or unverified schema constraints.

## Findings

1. Several tables persist tenant and parent identifiers independently:
   - `workspaces.user_id` has no FK to `auth.users.id`.
   - `workflows.workspace_id` references a workspace, but does not enforce that workspace and workflow have the same owner.
   - `executions.user_id` and `executions.workflow_id` have independent FKs; the database does not enforce owner equality.
   - `executions.workflow_version_id` references a version, but does not enforce that the version belongs to the execution's workflow.
   - `execution_logs` independently references execution, workflow, and user, without enforcing that all three belong together.
   - `deployed_workflows` independently references workflow and user, without enforcing owner equality.
2. Global-variable keys are not unique per workflow. The repository used transactional delete-then-insert replacement, but concurrent saves could interleave and duplicate keys were not rejected by the application.
3. Execution repository list, update, metrics, and delete paths were inconsistent: several checked only `executions.user_id`, not the owning workflow. These paths now also require an owning workflow row with the same user. Workflow-scoped listing and updates additionally constrain the supplied workflow ID.
4. `updateExecutionLog` previously accepted an omitted user ID and then updated by log ID alone. The unscoped path is removed; updates now require the authenticated user and verify the log's execution/workflow/owner tuple; callers may additionally supply the workflow ID for an exact match. The runtime logger persists this scoped update before broadcasting realtime events.

## Changes

- Added `packages/db/scripts/audit-tenant-integrity.mjs`.
- Added `pnpm --filter @neuron/db db:audit-tenant-integrity`.
- Added `packages/db/scripts/README.md` with invocation, read-only guarantee, exit codes, and review requirements.
- Audit runs all checks inside a PostgreSQL `READ ONLY` transaction, sets a 15-second statement timeout, reports a bounded sample and full finding count, and never performs repairs.
- Checks include workspace owner references, workflow/workspace owner mismatch, execution/workflow owner mismatch, execution/workflow-version mismatch, execution-log tuple mismatch, deployment/workflow owner mismatch, and duplicate global-variable keys.
- Tightened execution repository ownership predicates for workflow-scoped lists, updates, deletes, metrics, and recent-execution lists.
- Removed unscoped execution-log updates and reordered runtime log completion to persist/authorize before realtime broadcast.
- Serialized global-variable replacement with a transaction-scoped advisory lock keyed by workflow ID, and reject duplicate keys in a save request before deleting persisted rows. Added focused repository tests for lock ordering, duplicate rejection, and clearing all variables.

## Verification and limitations

- GitHub source review was performed against branch head `474a131dc00c08267ce0eba7281a87db8dacda0e`.
- No `DATABASE_URL` or disposable PostgreSQL instance was available in this session; the audit was not run against a database.
- No schema migration or data repair was applied. Composite constraints require audit results and a remediation plan first.
- GitHub Actions run [#47088746294](https://github.com/the-mindful-dude/clarity-make/actions/runs/47088746294) passed build, typecheck, lint, and tests on code commit `917e3f09821151482ce6e2fabadeed08d88b5009`; 54 test files and 336 tests passed.
- The audit was not run because no database credentials or disposable PostgreSQL instance were available. This is an explicit outstanding operational verification, not a claimed pass.
- The advisory lock prevents concurrent application saves from racing; a database unique constraint remains deferred until existing duplicate-key findings are reviewed.
