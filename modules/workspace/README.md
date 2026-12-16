# @repo/workspace

Owns Workspace membership, project-access inheritance, Workspace role policy, and persistence-facing access contracts.

## Public surface

- `@repo/workspace/client`: Workspace Admin/Editor/Viewer role contracts, authorization actions, access ports, and pure policy helpers.
- `@repo/workspace/server`: module registration and the PostgreSQL membership-access adapter.
- `@repo/workspace`: the deliberate package entry point.

## Access rules

A Workspace belongs to exactly one Organization. Every Workspace member must also be an Organization member of that same Organization; the database enforces this with a composite foreign key. Organization Owner/Admin may administer Workspace settings and memberships, but this administrative permission does not grant Project-content access.

- Admin: full Workspace administration, Project CRUD, Assembly edits/builds, execution, and deployment.
- Editor: Project/Assembly authoring, validation/build, and execution; no Workspace administration, deletion, or deployment.
- Viewer: read-only Project and execution-history access.

Projects inherit their role only from their containing Workspace. No Project-specific roles, ACLs, or membership overrides are provided.

## Persistence and composition

`createPostgresWorkspaceAccessAdapter` reads Workspace membership and Organization membership together. `listAccessibleWorkspaceIds` returns only explicit Workspace memberships; Organization administration alone is not included. `getProjectAuthorizationContext` resolves a Project through its Workspace and returns a fail-closed authorization context.

The application composition root registers this access port and must pass the resulting allowed Workspace IDs into Projects queries. A Projects repository must filter by those IDs and return the Workspace ID on each summary; the application facade filters the results again. The module does not import the Projects or Organization modules.

Migration `0009_organization_workspace_memberships` backfills existing Workspace owners into Organization Owner and Workspace Admin memberships. Unassigned legacy workflows receive a per-user Personal Workspace before `workspace_id` becomes required.

## Invitations

Workspace invitation role policy follows the shared [Organization/Workspace access contract](../../docs/architecture/ORGANIZATION_WORKSPACE_ACCESS.md). Workspace Admin can invite Editor/Viewer; Organization Owner/Admin may administer Workspace membership. The migration stores only token hashes and enforces one pending invitation per normalized email/scope. Invitation delivery and acceptance orchestration remain a follow-up implementation task.

## Testing

Pure policy tests cover all role/action boundaries, Organization-admin-without-Workspace-membership denial, and invitation role assignment. Persistence adapter tests verify that Workspace access queries join both Organization and Workspace membership.
