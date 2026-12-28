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

The PostgreSQL access adapter resolves the authenticated actor's Organization role using the requested Organization ID and actor ID from the trusted authentication adapter. It returns no context for a non-member and rejects malformed persisted roles. It also rejects blank and whitespace-padded Organization/actor identifiers before querying. The API application uses this persisted context for membership operations; request payloads cannot supply an Organization role or actor identity.

Invitation role authorization and lifecycle rules are documented in [the access contract](../../docs/architecture/ORGANIZATION_WORKSPACE_ACCESS.md). Invitation issuance, revocation, and verified-email acceptance are exposed through the Organization application/API composition. The service returns the bearer token once to its trusted caller; trusted email delivery remains an application-owned integration. The service returns the bearer token once to its trusted caller; email delivery must use a trusted notification channel without logging the token.

The server surface exposes role change, member removal, and ownership transfer through an injected repository. Role changes/removals use expected-role checks to avoid stale writes; ownership transfer locks the Organization row, verifies both memberships, demotes the current Owner before promoting the target to satisfy the one-Owner constraint, and commits both changes atomically. All three operations append versioned audit events to the immutable event log and transactional outbox in the same transaction. Audit payloads record Organization scope, actor and subject identities, and role transitions without email addresses or bearer credentials; an audit append failure rolls back the membership mutation. The API application authenticates each membership operation and derives the actor's role from persisted Organization membership before invoking these services. Invitation acceptance is also wired through the API application: the actor ID, email, and email-verification state come exclusively from the authentication provider result, and unverified or missing email claims are rejected before the invitation service is called.

## Testing

Pure policy tests cover Owner/Admin/Member action grants, invitation role assignment, membership removal, and owner-transfer restrictions. PostgreSQL adapter tests cover persisted role resolution, missing membership, malformed roles, and invalid scopes. The module has no direct dependency on technical workspace packages or sibling domain modules.


## PostgreSQL invitation lifecycle

Invitation issuance validates the injected clock and generated bearer token/digest pair before persistence. Invalid expiry calculations or token output fail safely without creating or replacing a pending invitation.

A bounded `expirePending({ limit })` maintenance operation uses PostgreSQL `clock_timestamp()` and `FOR UPDATE SKIP LOCKED` to expire due invitations concurrently without duplicate claims. Each status transition is appended to the immutable event log/outbox in the same transaction; an audit failure rolls back the whole batch. The maintenance operation caps batches at 500, orders oldest expiry first, and emits system-attributed expiry events without inventing an end-user actor.

The database-backed integration suite verifies pending-invitation replacement for a normalized email, token-digest persistence, successful acceptance and membership creation in one transaction, email mismatch rejection without consuming the invitation, expiration state transitions, existing-member protection, and Organization-scoped revocation. Invitation issuance/replacement, acceptance, expiry, and revocation append typed versioned events to the PostgreSQL outbox and immutable event log using the same transaction as the state change. Acceptance appends both membership-created and invitation-state events. If any audit append fails, the domain transaction aborts. Event payloads exclude bearer tokens and invitation email addresses. The application boundary separately requires provider-verified email claims before acceptance.


## PostgreSQL membership audit lifecycle

The PostgreSQL membership integration suite verifies transactional audit history for role changes, removals, and ownership transfers. Ownership transfer emits a dedicated event containing the previous Owner, new Owner, and authenticated actor; ordinary membership changes emit role-change or removal events.

## Organization metadata audit event

Organization name changes emit the versioned `organization.metadata-updated.v1` event in the same PostgreSQL transaction as the compare-and-swap metadata update. The payload records Organization ID, previous and new names, and the authenticated actor ID; it contains no invitation credentials or email addresses.

 
## Directory pagination indexes

Organization member pages use keyset ordering on `(created_at ASC, user_id ASC)` and are backed by `organization_memberships_directory_cursor_idx`. Pending invitation pages use `(created_at DESC, id ASC)` and are backed by the partial `organization_invitations_pending_directory_cursor_idx`, which contains only pending rows. These indexes match the application query predicates and tie-breakers; invitation rows outside the pending lifecycle do not add write or storage overhead to the directory index.

 
## Provider-synchronized member profiles

Migration `0014_organization_user_profile_projection` maintains a least-privilege profile projection from Supabase `auth.users`. A database trigger synchronizes email verification state and user metadata display name/avatar fields on identity creation or update, and removes the projection when the provider identity is deleted. Organization directory reads expose display names and avatar URLs to members; verified email is restricted to Owners/Admins. The profile table has row-level security enabled without client-facing policies, so the projection is consumed only through the trusted server-side persistence boundary.


### Profile metadata normalization and URL safety

The profile projection reads display metadata directly from the provider identity row, supports `full_name`, `name`, `display_name`, and `preferred_username` fallbacks, and treats empty preferred values as absent. Avatar metadata accepts only absolute HTTP(S) URLs from `avatar_url` or the provider `picture` field; other schemes are discarded before data reaches the directory read model.


### Legacy provider metadata column compatibility

Migration `0014` normalizes any pre-existing text-backed `auth.users.raw_user_meta_data` column to JSONB before installing the profile synchronization trigger. This preserves valid JSON payloads, gives missing values an empty-object default, and leaves already-JSONB Supabase installations semantically unchanged. The Concurrent acceptance/revocation is serialized on the invitation row; the integration suite verifies exactly one terminal transition, membership consistency, and exactly-once audit events.

PostgreSQL integration suite asserts the resulting database type as well as the synchronized metadata values.

 
## Organization lifecycle

The API application creates non-personal Organizations transactionally: the creator is persisted as the initial Owner and the creation event is appended to immutable event history/outbox in the same transaction. The create endpoint never accepts a caller-supplied actor or role.

Deletion is Owner-only and rechecks persisted Owner membership after locking the Organization row. Personal Organizations cannot be deleted. Organizations with dependent Workspaces are blocked until their Workspace lifecycle is resolved. The Organization row lock serializes deletion against ownership transfer and conflicts with the foreign-key key-share lock acquired by concurrent Workspace creation. Successful deletion and its audit event commit atomically; an audit failure rolls back the deletion. Existing UI/theme is unchanged.

 
### Safe Organization deletion ordering

Deletion first locks the Organization, rechecks its current Owner, and rejects any remaining Workspace. Once no Workspace exists, the transaction explicitly deletes Organization invitations before memberships because invitation inviter references use restrictive foreign keys. It then deletes the Organization and appends the deletion event. Any persistence or audit failure rolls back the entire operation.


Profile avatar projection validates each provider URL candidate independently. If `avatar_url` is blank or uses an unsupported scheme, a valid HTTP(S) `picture` value is used instead; unsafe candidates are never copied into the directory projection. Migration `0015` also repairs existing projection rows.


### Invitation acceptance and Organization deletion concurrency

Invitation acceptance discovers the invitation's Organization, acquires a `FOR KEY SHARE` lock on that parent row, and only then locks the invitation. Organization deletion acquires a stronger parent lock before touching dependent invitations. This consistent parent-before-child lock order prevents a deadlock between acceptance's membership foreign-key check and deletion's invitation cleanup. The invitation is re-read under lock and constrained to the discovered Organization before any membership or audit mutation.


### Transactional Organization mutation authorization

Membership role changes and removals now acquire the Organization parent lock before locking the actor's persisted membership. Role changes require a currently persisted Owner; removals require a currently persisted Owner, or an Admin removing a Member. Invitation issue and revocation follow the same parent-before-child lock order and re-evaluate the actor's persisted role inside the mutation transaction. Invitation Admin grants remain Owner-only; Admins can issue and revoke Member invitations only. This prevents a role revoked between API authorization and persistence from being reused as stale authority, while serializing child-row mutations against Organization deletion.

### Organization invitation expiry and deletion concurrency

The expiry worker discovers a bounded set of due invitations without locking child rows, then acquires `FOR KEY SHARE` locks on their Organizations in deterministic ID order before claiming invitation rows with `FOR UPDATE SKIP LOCKED`. This preserves the parent-before-child lock order used by acceptance, issue/revocation, membership mutations, and Organization deletion. If deletion wins the parent lock, expiry waits and then skips the removed Organization; if expiry wins, deletion waits until the expiry transition and its audit event commit. The batch remains bounded and audit-atomic.


## Organization membership removal and Workspace cascades

Removing a non-owner Organization membership takes an exclusive row lock on the Organization before checking the actor or deleting the target membership. Before the cascade, the repository locks affected Workspaces in deterministic order and rejects removal when the target is the final explicit Workspace Admin in any of them. The caller must promote a replacement Workspace Admin first. This preserves Workspace administrator continuity across Organization-level cascades, not only Workspace-scoped role changes. The membership's Workspace-membership foreign-key cascade therefore runs while Workspace invitation acceptance and membership mutations are excluded by their parent-first Organization locks. This prevents a child-first cascade from deadlocking with a transaction that already holds a Workspace parent lock and is waiting to establish Organization membership. Role changes that do not cascade continue to use a shared parent lock; ownership transfer retains its exclusive Organization lock.


### Durable invitation inviter attribution

Invitation rows retain the inviter's provider user identity, not a live Organization-membership reference. Removing an Organization member therefore cascades their Workspace memberships without blocking on historical Organization or Workspace invitations. Both invitation tables keep a restrictive foreign key to `auth.users`, so attribution remains referentially valid for the lifetime of the identity; account deletion remains blocked while invitation history references that identity. Organization and Workspace deletion continue to cascade their own invitation records.


## Database-enforced Organization ownership

Migration `0019_organization_owner_membership_invariant` adds a deferred constraint trigger requiring every membership insertion, update, or deletion to leave each affected, surviving Organization with exactly one Owner membership at transaction commit. The existing partial unique index continues to prevent multiple Owners; the deferred trigger closes the complementary zero-Owner gap. Deferral permits atomic ownership transfer (demote then promote) and initial Organization creation (Organization then Owner membership) within one transaction. Cascading Organization deletion is allowed because the parent no longer exists when the deferred membership check runs. PostgreSQL integration coverage verifies direct Owner demotion and deletion both fail and roll back, while the existing ownership-transfer test proves the valid transition remains supported.


The database enforces the one-Owner invariant with deferred constraint triggers on both Organization creation and membership writes. Organization creation and its initial Owner membership must therefore commit in the same transaction; direct SQL cannot create an Owner-less Organization or remove/move/demote its final Owner. The partial unique index continues to enforce the upper bound of one Owner.
