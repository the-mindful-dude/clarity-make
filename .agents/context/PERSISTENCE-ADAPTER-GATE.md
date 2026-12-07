# Persistence adapter gate

## Current schema facts

The current database schema is not yet the target tenant-scoped project model:

- The checked-in schema contains no organization or organization/workspace membership tables.
- `workspaces.user_id` is the owner-user field; there is no membership relation that can resolve organization or workspace roles.
- `workflows.user_id` is required and `workflows.workspace_id` is nullable. The workflow row has no authoritative current-revision column.
- `workflow_versions.version_number` stores version-history numbers and graph snapshots. The schema does not declare a unique constraint on `(workflow_id, version_number)`.
- The repository's `createWorkflowVersion` helper inserts a version row directly. `getLatestWorkflowVersion` filters by workflow ID and orders by version number, but does not implement an expected-revision compare-and-swap update.
- The checked-in SQL migrations do not declare row-level security policies. Deployed Supabase policies must be inspected independently before relying on them.

The projects domain already models a monotonically increasing revision and rejects stale expected revisions. The legacy version-history table alone does not enforce that invariant under concurrent writes.

## Decision

Do not implement a nominal tenant-scoped persistence adapter against this schema. Mapping `user_id` to `tenantId` would conflate a person with an organization. Treating the latest `workflow_versions.version_number` as an atomic project revision without a uniqueness constraint and compare-and-swap transaction would permit duplicate or lost revisions.

The existing user-owned database operations remain a legacy application concern until the organization/workspace and project ownership model is implemented. The replaceable persistence adapter belongs in FND-031 after FND-022 and FND-023 establish the authoritative ownership and revision contracts.

## Required prerequisites

- Define and approve the organization/workspace role-to-action matrix and membership rules.
- Add organization, membership, and tenant ownership relationships with enforceable foreign keys and indexes.
- Define the authoritative project revision and implement atomic expected-revision updates, including a unique workflow/version constraint where version rows remain the history store.
- Prepare a dry-run/backfill, integrity verification, and rollback plan for existing user-owned records.
- Verify the deployed Supabase RLS policies and add tenant-isolation, unauthorized cross-tenant access, and concurrent revision-conflict tests before switching application paths.

Do not expose a persistence adapter as production-ready until these conditions are verified in CI.
