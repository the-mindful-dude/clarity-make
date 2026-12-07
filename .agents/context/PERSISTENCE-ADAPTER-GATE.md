# Persistence adapter gate

## Current schema facts

The current database schema is not the target tenant-scoped project model:

- `auth.users` is the only identity table in the inspected schema.
- `workspaces.user_id` is a required owner-user foreign key; there is no organization or workspace-membership table.
- `workflows.user_id` is a required owner-user foreign key, while `workspace_id` is nullable.
- The workflow/project persistence schema has no persisted project revision field or compare-and-swap update contract.
- The `modules/projects` domain already models a monotonically increasing revision and rejects stale expected revisions, but that invariant is not yet persisted by the legacy database schema.

## Decision

Do not implement a nominal tenant-scoped persistence adapter against this schema. Mapping `user_id` to `tenantId` would conflate a person with an organization. Synthesizing revision values in an adapter would not provide durable optimistic concurrency or prevent lost updates.

The existing user-owned database operations remain a legacy application concern until the organization/workspace and project ownership model is implemented. The replaceable persistence adapter belongs in FND-031 after FND-022 and FND-023 establish the authoritative ownership and revision contracts.

## Required prerequisites

- Define and approve the organization/workspace role-to-action matrix and membership rules.
- Add organization, membership, and tenant ownership relationships with enforceable foreign keys and indexes.
- Persist project revisions and implement atomic expected-revision updates.
- Prepare a dry-run/backfill, integrity verification, and rollback plan for existing user-owned records.
- Add tenant-isolation, unauthorized cross-tenant access, and concurrent revision-conflict tests before switching application paths.

Do not expose a persistence adapter as production-ready until these conditions are verified in CI.
