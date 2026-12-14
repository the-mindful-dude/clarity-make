# @repo/organization

Owns Organization membership vocabulary and the Organization-level authorization policy.

## Public surface

- `@repo/organization/client`: Owner/Admin/Member role contracts, Organization actions, authorization port and pure policy helpers.
- `@repo/organization/server`: the module registration descriptor and its server-side exports.
- `@repo/organization`: the deliberate package entry point.

## Authorization contract

The Organization Owner is the only role that can transfer ownership, delete an Organization, or assign/change the Admin role. Organization Admin can manage Organization metadata, connections, membership, and Workspace administration, but cannot grant Admin. Members can read Organization metadata and membership directory only.

Organization Owner/Admin status does not grant Project-content access. Project access requires an explicit Workspace membership and is evaluated by the Workspace module. The Organization module does not import or depend on the Workspace or Projects modules.

## Persistence boundary

Migration `0009_organization_workspace_memberships` adds Organization membership and invitation storage. Workspace membership references an Organization membership for the same Organization. Invitation rows store SHA-256 token digests, never bearer tokens.

Invitation role authorization and lifecycle rules are documented in [the access contract](../../docs/architecture/ORGANIZATION_WORKSPACE_ACCESS.md). The initial module exposes the policy and registration contract; invitation delivery/acceptance orchestration remains a follow-up implementation task.

## Testing

Pure policy tests cover Owner/Admin/Member action grants, invitation role assignment, membership removal, and owner-transfer restrictions. The module has no direct dependency on technical workspace packages or sibling domain modules.
