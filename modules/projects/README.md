# @repo/projects

Owns project-facing contracts, Workspace-scoped project reads, and transactional project lifecycle writes over the existing workflow-backed persistence model.

## Public entry points

- `@repo/projects/client`: browser-safe project summary and access-port contracts.
- `@repo/projects/server`: client contracts, module registration, `createPostgresProjectAccessAdapter`, `createPostgresProjectCommandAdapter`, and `createPostgresProjectGitHubSyncAdapter`.
- `@repo/projects`: browser-safe common contracts.

## Contract and dependencies

The `ProjectAccessPort` returns accessible project summaries and authenticated project details for a trusted `ActorContext`. The `ProjectCommandPort` creates projects, updates metadata, and transitions lifecycle state. The PostgreSQL adapter reads the existing `workflows` table, returns workflow IDs/names/Workspace IDs plus the exact database timestamp used as the project mutation version, and uses a parameterized `ANY($1::uuid[])` scope predicate. It validates actor/scope inputs and decoded rows, bounds scope size, rejects duplicate or malformed Workspace IDs, and sanitizes persistence failures. It does not treat workflow creator ownership as a replacement for Workspace membership. The module may observe the core actor-context-established event through the core event bus; it does not import authentication. It depends only on `@repo/core`.

## Project lifecycle writes

- Creation requires a persisted Workspace Admin or Editor membership, creates a draft project, and stores the authenticated actor as the legacy workflow creator.
- Metadata updates and lifecycle transitions lock the workflow row and hold the matching Workspace membership row with `FOR SHARE` through transaction completion. This prevents membership removal from racing an authorized write.
- Mutation receipts include the exact PostgreSQL `updated_at` value. Every metadata update and lifecycle transition must supply that value as `expectedUpdatedAt`; the SQL write compares it in the same statement and returns `PROJECT_VERSION_CONFLICT` when a stale client attempts to overwrite a newer change.
- Project writes do not authorize from `workflows.user_id`; the legacy creator column is retained for compatibility only.
- Lifecycle transitions are explicit: draft → active/archived, active → draft/archived, and archived → draft. Archiving is treated as `delete-project` and therefore requires Workspace Admin; other lifecycle changes require Workspace Admin or Editor. The legacy `is_active` flag is synchronized with lifecycle status.
- Archived projects are immutable: metadata updates are rejected until the project is restored through the explicit lifecycle transition. This prevents edits to archived records from bypassing the restore workflow.
- Project command inputs normalize names and descriptions at the persistence boundary; whitespace-only descriptions are stored as `NULL`, while explicit `null` continues to clear a description. Optimistic-concurrency tokens must match the database timestamp representation rather than merely being parseable date strings.
- Project read and write adapters validate actor identifiers as UUIDs before issuing SQL, keeping the persistence boundary aligned with the UUID-backed membership schema.
- Persistence failures and unauthorized/missing project cases return stable sanitized errors. No schema change is required because the existing workflow columns already support these operations.

The application facade exposes authenticated `getProject`, `createProject`, `updateProject`, and `transitionProject` operations. Project detail reads return persisted description, lifecycle status, creation timestamp and concurrency timestamp; the SQL joins the persisted Workspace and both membership tables, requiring current Organization and Workspace membership, and returns the same not-found result for absent and inaccessible projects. Repository-level membership checks remain authoritative even if callers bypass higher-level UI authorization.

## Tests

Adapter contract tests cover Workspace scope enforcement, authenticated project detail reads, malformed scope/rows, lifecycle authorization, optimistic concurrency conflicts and sanitized persistence failures under `modules/projects/tests/`. Application integration coverage verifies the default PostgreSQL adapter is wired into composition and receives only persisted Workspace IDs.

## Workspace access boundary

Project summaries include their `workspaceId` and opaque `updatedAt` concurrency token. The application composition root
resolves allowed Workspace IDs from the authenticated actor's persisted
Workspace memberships and supplies that scope to `ProjectAccessPort`. Project
repositories must constrain their query to those Workspace IDs. The
application facade also filters returned summaries against the same trusted
Workspace ID set as a defense-in-depth boundary. Organization Owner/Admin
status without Workspace membership is not sufficient to list Project content.


## Mutation receipts

Project create, metadata update, and lifecycle transition operations return the persisted description alongside the project identity, Workspace, lifecycle status, and exact database concurrency timestamp. The PostgreSQL statements return the description in the same write statement, so callers receive the committed normalized value (including `null` for cleared or whitespace-only descriptions) without issuing a follow-up read that could observe a later concurrent mutation. Malformed persisted description values fail closed during receipt decoding.


## Live Workspace authorization on project lists

Project list reads bind the authenticated actor directly into the SQL query and join `workspace_memberships` at read time. Caller-supplied Workspace IDs remain a bounded scope filter, but are no longer treated as proof of current membership. This prevents a stale Workspace scope assembled earlier in the request from exposing projects after membership has been revoked. Admins, editors, and viewers retain read access; write authorization remains separately enforced by the command adapter.


Project list reads treat an empty Workspace membership scope as a valid empty result and return before querying PostgreSQL. This supports newly onboarded actors and actors whose memberships have all been revoked without turning an ordinary no-access state into an adapter validation error.


## Organization membership revocation safety

Project list and detail queries now require both a live Workspace membership and a live Organization membership, joined through the Workspace's persisted Organization ID. Project creation, metadata updates, and lifecycle transitions enforce the same dual-membership requirement inside their write transaction and hold both membership rows with `FOR SHARE` until commit. This prevents a stale Workspace membership row from preserving project access after Organization membership removal, and serializes project writes against concurrent removal or role changes in either membership table. No schema migration or UI/theme change is required.


## GitHub repository synchronization boundary

The browser-safe Project contract now defines a single repository binding per Project and a revision-fenced synchronization lifecycle. The binding captures Organization GitHub App installation identity, immutable GitHub repository identity, default/selected branch, Assembly path, last successful commit and Project revision, sync revision/status, and structured conflict metadata. Installation credentials and access tokens are excluded from all domain contracts.

The core `GitHubRepositoryPort` isolates installation lookup, repository discovery/creation, branch-head inspection, compare, and optimistic commit operations from the GitHub SDK/API. The Projects module owns authorization and the Project-to-repository relationship; application composition supplies the core provider and a persistence implementation. Sync start is accepted only when both the persisted sync revision and expected remote head match. Completion is accepted only for the exact Project revision captured at start. Conflicts preserve the last successful checkpoint and cannot be silently cleared by starting another sync.

The current slice includes the provider-neutral port, Project synchronization contract, PostgreSQL installation and repository-binding schemas, migration, authorization-aware persistence adapter, and application-facade operations for inspecting and disconnecting a binding. Repository connect is currently an internal persistence operation that requires a pre-existing active Organization installation projection and verified repository metadata. The concrete GitHub API adapter, installation webhook/signature lifecycle, provider-verified connect orchestration, and remote synchronization worker remain open under FND-044; this is not yet an end-to-end GitHub integration.


### GitHub App installation lifecycle

The Projects server exports `createPostgresProjectGitHubInstallationLifecycleAdapter`. It applies verified `suspend`, `unsuspend`, and `deleted` events in one PostgreSQL transaction, deduplicates delivery IDs, rejects delivery-ID collisions, and ignores stale provider timestamps. Suspension fences active synchronization and marks bindings failed; uninstall marks bindings disconnected while retaining repository identity. The caller must verify `X-Hub-Signature-256` against the original raw request body. Initial installation-to-Organization association and the concrete GitHub App credential/provider adapter remain separate integration work.


The API exposes `POST /api/v1/github/webhooks` for GitHub App installation lifecycle events. Configure `GITHUB_APP_WEBHOOK_SECRET` with the exact secret configured in the GitHub App settings (minimum 32 non-padded characters). The route verifies the HMAC over raw request bytes before parsing or dispatching the event; it is mounted ahead of the global JSON body parser.


### Organization installation registration

The application exposes `registerVerifiedGitHubInstallation` for the post-installation callback/provider orchestration. It authenticates the actor, requires Organization owner/admin authorization, and persists only Organization-type installation metadata obtained from a server-side GitHub verification. Re-registration is limited to the same installation ID and monotonically newer provider timestamps; an installation cannot be reassigned to another Organization. This operation does not itself call GitHub or verify OAuth state—the provider/callback layer must do so before invoking it.


### Verified initial remote baseline

Repository connection now persists the selected branch HEAD obtained from the installation-scoped GitHub API in `last_synced_commit_sha` as part of the initial binding insert. This is the first synchronization's expected remote base; it is not a claim that a Project revision has already been published. The initial connect route passes only the server-verified SHA into the application and persistence boundary. This prevents a newly connected, already-populated repository from being represented as an empty remote branch and rejected by the compare-and-swap sync-start check.


Sync start and completion both re-check that the binding's Organization GitHub App installation is still active. Installation lifecycle events already revision-fence in-flight operations; this additional SQL predicate prevents a previously failed binding from starting a new synchronization while its installation is suspended or uninstalled, and prevents completion if the installation is no longer active.
