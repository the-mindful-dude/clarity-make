# @repo/organization

Owns Organization membership vocabulary and the Organization-level authorization policy.

## Public surface

- `@repo/organization/client`: Owner/Admin/Member role contracts, Organization actions, authorization and persisted-access ports, and pure policy helpers.
- `@repo/organization/server`: module registration, PostgreSQL access adapter, membership and invitation services/repositories.
- `@repo/organization`: the deliberate package entry point.

## Authorization contract

The Organization Owner is the only role that can transfer ownership, delete an Organization, or assign/change the Admin role. Organization Admin can manage Organization metadata, connections, membership, and Workspace administration, but cannot grant Admin. Members can read Organization metadata and membership directory only.

Organization Owner/Admin status does not grant Project-content access. Project access requires an explicit Workspace membership and is evaluated by the Workspace module. The Organization module does not import or depend on the Workspace or Projects modules.

## Persistence boundary

Migration `0009_organization_workspace_memberships` adds Organization membership and invitation storage. Workspace membership references an Organization membership for the same Organization. Invitation rows store SHA-256 token digests, never bearer tokens.

The PostgreSQL access adapter resolves the authenticated actor's Organization role using the requested Organization ID and actor ID from the trusted authentication adapter. It returns no context for a non-member and rejects malformed persisted roles. The API application uses this persisted context for membership operations; request payloads cannot supply an Organization role or actor identity.

Invitation role authorization and lifecycle rules are documented in [the access contract](../../docs/architecture/ORGANIZATION_WORKSPACE_ACCESS.md). Invitation issuance, revocation, and verified-email acceptance remain service-level operations; trusted email delivery and authenticated acceptance wiring remain application-owned follow-up work. The service returns the bearer token once to its trusted caller; email delivery must use a trusted notification channel without logging the token.

The server surface exposes role change, member removal, and ownership transfer through an injected repository. Role changes/removals use expected-role checks to avoid stale writes; ownership transfer locks the Organization row, verifies both memberships, demotes the current Owner before promoting the target to satisfy the one-Owner constraint, and commits both changes atomically. The API application now authenticates each membership operation and derives the actor's role from persisted Organization membership before invoking these services.

## Testing

Pure policy tests cover Owner/Admin/Member action grants, invitation role assignment, membership removal, and owner-transfer restrictions. PostgreSQL adapter tests cover persisted role resolution, missing membership, malformed roles, and invalid scopes. The module has no direct dependency on technical workspace packages or sibling domain modules.
