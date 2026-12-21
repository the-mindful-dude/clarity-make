# Organization and Workspace Access Contract

This document defines the initial server-side authorization contract for FND-022. It is the authoritative role/action and invitation policy for the first Organization and Workspace modules.

## Tenant boundaries

- An Organization is the ownership and administration boundary.
- A Workspace belongs to exactly one Organization.
- A Project belongs to exactly one Workspace. Project access derives from Workspace membership; there are no project-level roles, ACLs, or membership overrides.
- Organization membership does not grant Project content access. An Organization Owner or Admin without Workspace membership may manage organization/workspace administration, but cannot read Project content, Assemblies, execution history, or results.
- Organization identity, membership, Workspace membership, and Project scope are derived from trusted server-side records. Never accept a client-supplied owner or organization role as authorization evidence.

## Organization role/action matrix

| Action | Owner | Admin | Member |
|---|---:|---:|---:|
| Read Organization profile and member directory | Allow | Allow | Allow |
| Update Organization name and description | Allow | Allow | Deny |
| Manage Organization-level connections and policy metadata | Allow | Allow | Deny |
| Invite an Organization Member | Allow | Allow | Deny |
| Invite or assign an Organization Admin | Allow | Deny | Deny |
| Change an Organization role (except Owner transfer) | Allow | Deny | Deny |
| Remove an Admin | Allow | Deny | Deny |
| Remove a Member | Allow | Allow | Deny |
| Create or archive a Workspace | Allow | Allow | Deny |
| Administer Workspace settings and membership | Allow | Allow | Deny |
| Transfer Organization ownership | Allow | Deny | Deny |
| Delete the Organization | Allow | Deny | Deny |

Organization Admin cannot grant themselves Owner or grant another user Admin. Only the current Owner may change an existing Organization role, transfer ownership, or delete the Organization. Organization Admin may remove Member memberships but cannot change role assignments. Ownership transfer is atomic: the target becomes Owner and the previous Owner becomes Admin. The Organization must never have more than one Owner. The Owner cannot be removed or demoted through ordinary membership operations.

Organization Owner/Admin administration of Workspace settings and memberships does not imply Workspace content access. To read or modify a Project, the actor must also hold a Workspace role.

## Workspace role/action matrix

| Action | Admin | Editor | Viewer |
|---|---:|---:|---:|
| Discover Workspace metadata as an Organization member | Allow | Allow | Allow |
| Read Projects, Assembly definitions, revisions and layouts | Allow | Allow | Allow |
| Read build and execution history, logs and results | Allow | Allow | Allow |
| Create Projects and edit Project/Assembly drafts | Allow | Allow | Deny |
| Create revisions, validate and build Assemblies | Allow | Allow | Deny |
| Execute an authorized build on a configured target | Allow | Allow | Deny |
| Delete/archive Projects | Allow | Deny | Deny |
| Deploy, promote or roll back a deployment | Allow | Deny | Deny |
| Manage Workspace settings | Allow | Deny | Deny |
| Invite/remove Workspace Editors and Viewers | Allow | Deny | Deny |
| Assign Workspace Admin | Deny | Deny | Deny |
| Manage Workspace integration references | Allow | Deny | Deny |

Organization Owner/Admin may administer Workspace settings and memberships under the Organization matrix even without a Workspace role. That administrative exception does not grant access to Project content, Assembly source, execution data, or deployment controls. A Workspace Admin cannot assign another Workspace Admin; assignment of that role is reserved to Organization Owner/Admin. Workspace Admin can invite/assign Editor and Viewer.

Workspace Editor can author and build but cannot deploy, manage Workspace settings/members, or delete Projects. Workspace Viewer is read-only, including execution records/results. High-impact deployment operations remain Admin-only and must still satisfy any environment approval policy.

## Project inheritance

A Project has one non-null `workspace_id`. Its effective role is the actor's membership role in that Workspace. A change to Workspace membership or role immediately affects every Project in the Workspace. No Project-specific authorization override is permitted in the initial model.

## Invitation lifecycle

- Organization invitations may target Member or Admin; Owner is never an invitation role. Owner may invite either role. Admin may invite Member only.
- Workspace Admin may invite Editor or Viewer. Organization Owner/Admin may invite Workspace Admin, Editor, or Viewer as part of Workspace administration.
- Invitation email is trimmed and normalized to lowercase before uniqueness checks or persistence. Only a matching verified email on the authenticated account may accept.
- Generate a cryptographically random, single-use token. Persist only its SHA-256 digest (lowercase hexadecimal), never the bearer token. Deliver the bearer token through the trusted notification flow; never log it.
- Invitations expire seven days after issuance. An invitation is pending and grants no permission until accepted.
- An invitation can be revoked by an actor authorized to manage that scope, but revocation is also fenced by the role the actor is allowed to invite: Organization Admin may revoke Member invitations but not Admin invitations; Workspace Admin may revoke Editor/Viewer invitations but not Workspace Admin invitations. Organization Owner/Admin may revoke any Workspace invitation. Expired/revoked/accepted invitations cannot be accepted or reused.
- At most one pending invitation exists for the same normalized email and Organization/Workspace scope. A resend revokes the previous pending invitation and creates a new token digest/expiry; it does not mutate membership. Issuance serializes replacements per scope/email pair before inserting, in addition to the partial unique index, so concurrent resends do not race into duplicate pending rows.
- Invitation services return the bearer token once to their trusted caller. They do not send email directly; application composition must integrate a trusted notification provider and must never log or persist the plaintext token.
- Acceptance runs in one transaction: lock and validate the pending invitation, verify token digest, expiry and authenticated verified email, create the Organization membership if required, create the Workspace membership when applicable, then mark the invitation accepted. A Workspace invitation creates Organization Member membership if the invitee is not already an Organization member; an existing Organization role is preserved.
- Acceptance does not silently change an existing Workspace role. If the invitee already belongs to the Workspace, return a membership-conflict result and use the explicit role-change operation instead.
- Role change/removal is a distinct authorized operation. Organization and Workspace membership changes use expected-role predicates and scope-qualified SQL predicates to reject stale writes and cross-tenant updates. Audit-event integration for invitation revocation, membership changes, and ownership transfer remains outstanding. A Workspace Admin may change/remove Editor and Viewer memberships but cannot grant, change, or remove Workspace Admin; Organization Owner/Admin may manage all Workspace roles. Organization membership changes use expected-role predicates to reject stale writes. The Owner cannot be changed or removed through ordinary operations. Ownership transfer locks the Organization row, verifies both persisted memberships, demotes the current Owner before promoting the target, and commits atomically. An Organization Admin cannot grant or remove Organization Admin; a Workspace Admin cannot grant Workspace Admin.
- Invitation rows record the inviter and accepting user. Persisted actor/correlation audit events for revocation, membership changes, and ownership transfer are not yet implemented and remain an explicit follow-up.

The seven-day lifetime is the initial product policy; keep expiry configurable at the invitation service boundary, but do not silently extend or bypass an already-issued invitation.

## Data integrity requirements

- Every Workspace has a non-null Organization.
- Every Workspace membership references both a Workspace and an Organization membership for the same Organization. Enforce this with composite foreign keys, not only application validation.
- Every Project has a non-null Workspace after the legacy backfill.
- Organization membership has a unique `(organization_id, user_id)` key and a partial unique index permitting at most one Owner per Organization.
- Pending invitations have a unique (scope, normalized email) index. Store token hashes only.
- Ownership transfer, invitation acceptance, role change and membership removal are transactional. A concurrent invitation accept or owner transfer must not produce duplicate membership or owner rows.
- All read/write queries include tenant scope. A Workspace ID alone is not proof that the actor belongs to its Organization or Workspace.

## Deliberate boundaries

- No Project-specific roles, ACLs or membership overrides.
- No implicit Project-content access for Organization Owner/Admin.
- No user-supplied tenant IDs as authorization authority.
- No permanent invitation links or plaintext invitation-token persistence.
- No UI changes are part of this foundation slice.

 
## Organization creation and deletion lifecycle

Creating an Organization is an authenticated application operation, not a client-selected ownership assignment. The server persists the authenticated creator as the initial Owner and appends the creation event in the same transaction.

Only the current Owner may delete an Organization. Personal Organizations are protected from deletion. An Organization with dependent Workspaces cannot be deleted; those Workspaces must first be explicitly migrated or removed through their own lifecycle. Deletion locks the Organization row and rechecks the Owner membership inside the transaction. This serializes against ownership transfer and Workspace creation through the Organization foreign key. Successful deletion is audited atomically.
