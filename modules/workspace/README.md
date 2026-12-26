# @repo/workspace

Owns Workspace membership, project-access inheritance, Workspace role policy, and persistence-facing access contracts.

## Public surface

- `@repo/workspace/client`: Workspace Admin/Editor/Viewer role contracts, authorization actions, access ports, and pure policy helpers.
- `@repo/workspace/server`: module registration and PostgreSQL access, membership, and invitation adapters.
- `@repo/workspace`: the deliberate package entry point.

## Access rules

A Workspace belongs to exactly one Organization. Every Workspace member must also be an Organization member of that same Organization; the database enforces this with a composite foreign key. Organization Owner/Admin may administer Workspace settings and memberships, but this administrative permission does not grant Project-content access.

- Admin: full Workspace administration, Project CRUD, Assembly edits/builds, execution, and deployment.
- Editor: Project/Assembly authoring, validation/build, and execution; no Workspace administration, deletion, or deployment.
- Viewer: read-only Project and execution-history access.

Projects inherit their role only from their containing Workspace. No Project-specific roles, ACLs, or membership overrides are provided.

## Persistence and composition

`createPostgresWorkspaceAccessAdapter` reads Workspace membership and Organization membership together. `listAccessibleWorkspaceIds` returns only explicit Workspace memberships; Organization administration alone is not included. `getProjectAuthorizationContext` resolves a Project through its Workspace and returns a fail-closed authorization context.

The application composition root registers the access, membership, and invitation ports and exposes Workspace operations through `@repo/application/api`. It resolves actor authorization from persisted Workspace/Organization membership before every mutation and must pass the resulting allowed Workspace IDs into Projects queries. A Projects repository must filter by those IDs and return the Workspace ID on each summary; the application facade filters the results again. The module does not import the Projects or Organization modules.

Migration `0009_organization_workspace_memberships` backfills existing Workspace owners into Organization Owner and Workspace Admin memberships. Unassigned legacy workflows receive a per-user Personal Workspace before `workspace_id` becomes required.

## Invitations

Invitation issuance validates the injected clock and generated bearer token/digest pair before persistence. Invalid expiry calculations or token output fail safely without creating or replacing a pending invitation.

Workspace invitation role policy follows the shared [Organization/Workspace access contract](../../docs/architecture/ORGANIZATION_WORKSPACE_ACCESS.md). Workspace Admin can invite Editor/Viewer; Organization Owner/Admin may administer Workspace membership. The migration stores only token hashes and enforces one pending invitation per normalized email/scope. The API application facade exposes authenticated issuance, revocation, and acceptance. Acceptance derives the actor ID and verified email from the authentication provider and atomically creates the required Organization Member and Workspace membership. Issuance/replacement, acceptance, expiry, and revocation append typed versioned events to the PostgreSQL outbox and immutable event log in the same transaction as the invitation and membership writes. Acceptance records both Workspace membership creation and invitation acceptance. Event payloads exclude bearer tokens and invitation email addresses; audit append failures abort the domain transaction. Invitation delivery remains an application-owned integration.

## PostgreSQL tenant isolation

The PostgreSQL access adapter rejects blank and whitespace-padded actor, Workspace, and Project scope identifiers before issuing a query.

The database-backed integration suite creates isolated Organizations, users, and Workspaces and verifies that composite foreign keys reject cross-Organization memberships and mismatched Workspace/Organization pairs. It also verifies that role changes and invitation revocation cannot cross Workspace scope, invitation issuance cannot pair a Workspace with another Organization, and invitation acceptance commits the Organization membership, Workspace membership, and accepted invitation state together. Project authorization is tested against a real Workspace-owned Project: an explicit same-Organization Workspace member receives the persisted Workspace role, an Organization Owner without explicit Workspace membership receives administration context but no Project-content role, and a member of another Organization receives no access context. PostgreSQL assertions verify durable event-log entries for invitation issuance/acceptance, membership creation, role changes, and membership removal. These tests run when `DATABASE_URL` is available; CI provisions PostgreSQL and applies migrations before running them.

A bounded `expirePending({ limit })` maintenance operation uses PostgreSQL `clock_timestamp()` and `FOR UPDATE SKIP LOCKED` to expire due invitations concurrently without duplicate claims. Each status transition is appended to the immutable event log/outbox in the same transaction; an audit failure rolls back the whole batch. The maintenance operation caps batches at 500, orders oldest expiry first, and emits system-attributed expiry events without inventing an end-user actor.

## Testing

Pure policy tests cover all role/action boundaries, Organization-admin-without-Workspace-membership denial, and invitation role assignment. Persistence adapter tests verify that Workspace access queries join both Organization and Workspace membership, reject malformed persisted Workspace identifiers, and propagate database failures rather than converting them into missing access. Application-composition tests verify that Workspace Editors cannot issue invitations and that denied invitation operations do not reach persistence.


## Workspace administrator continuity

Workspace membership mutations lock the parent Organization before the Workspace row. Changes that demote or remove a Workspace Admin then upgrade the Workspace lock to FOR UPDATE before checking the target membership and remaining administrators. The repository refuses a Workspace-scoped role change or removal when it would leave the Workspace with no explicit Workspace Admin. This consistent parent-first lock order serializes concurrent administrator demotions/removals and avoids a child-first lock cycle with Organization deletion. Promote a replacement administrator before removing or demoting the current final administrator. Organization-level membership revocation also checks every affected Workspace before cascading: removal is rejected when it would leave any Workspace without an explicit Admin. Promote a replacement administrator before revoking the Organization membership.


### Invitation inviter attribution

Workspace invitation `invited_by` references the provider user identity rather than a current Organization membership. A member can leave the Organization and have their Workspace memberships cascade away while historical invitation attribution remains intact. The restrictive user foreign key prevents deleting an identity while retained invitation history still names it; deleting the Workspace or Organization removes its invitations through the tenant foreign keys.


### Persisted authorization for invitation issuance

Workspace invitation issuance and revocation recheck the actor's current Organization and Workspace memberships inside the tenant-locked transaction. Organization Owners/Admins may issue or revoke all Workspace roles; Workspace Admins may issue or revoke non-Admin invitations only; stale access contexts and removed members fail closed. The authorization reads share the membership rows before invitation and delivery-intent writes, so concurrent Organization membership removal is serialized by the parent lock.


### Persisted authorization for Workspace membership mutations

Workspace membership role changes and removals acquire the Organization lock first and an exclusive Workspace parent lock before re-reading the actor's current Organization and Workspace memberships inside the transaction. The exclusive Workspace lock serializes membership mutations before administrator-invariant checks, avoiding a shared-to-exclusive lock upgrade cycle. PostgreSQL integration coverage races two administrator demotions and verifies that exactly one succeeds, the other observes the final-admin invariant, and only the committed mutation is audited. Organization Owners/Admins retain the full Workspace role ceiling; Workspace Admins can manage Editor/Viewer memberships only. The persisted role ceiling is intersected with the application authorization snapshot, so a stale snapshot cannot grant privileges and a changed actor role cannot retain former authority. Denied mutations return a forbidden outcome before target membership writes or audit events.

### System-attributed expiry discovered during acceptance

When an invitee attempts to accept an already-expired Workspace invitation, the repository records the expiry transition with null actor and subject identities. The invitee is the observer of the expired state, not the actor responsible for the system lifecycle transition. This matches the bounded expiry worker's audit semantics; successful acceptance and already-member revocation continue to identify the authenticated user.
