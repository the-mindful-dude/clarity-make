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

Invitation role authorization and lifecycle rules are documented in [the access contract](../../docs/architecture/ORGANIZATION_WORKSPACE_ACCESS.md). The server surface provides invitation issuance, revocation, and acceptance through an injected repository port. Invitation creation enforces the Owner/Admin role matrix, normalizes email, generates a 256-bit URL-safe bearer token, and returns that token once for a trusted delivery channel. The PostgreSQL repository stores only the SHA-256 digest, replaces an earlier pending invitation for the same normalized email, and accepts under a row lock. Acceptance requires a verified matching email, creates membership in the same transaction, and cannot create duplicate memberships under concurrent accepts. A seven-day lifetime is enforced by the service. Replacements are serialized per Organization/email pair before the pending-email unique index is used. The service returns the bearer token to its caller; email delivery remains an application-owned integration and must use a trusted notification channel without logging the token. The server surface also exposes role change, member removal, and ownership transfer through an injected membership repository. Role changes/removals use expected-role checks to avoid stale writes; ownership transfer locks the Organization row, verifies both memberships, demotes the current Owner before promoting the target to satisfy the one-Owner constraint, and commits both changes atomically. Role changes and removals use expected-role predicates so stale clients cannot silently overwrite a newer membership state. The repository refuses to change or remove the Owner outside the dedicated transfer operation.

## Testing

Pure policy tests cover Owner/Admin/Member action grants, invitation role assignment, membership removal, and owner-transfer restrictions. The module has no direct dependency on technical workspace packages or sibling domain modules.
