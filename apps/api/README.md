# API application

Express API runtime for Clarity Make. The process composes the provider-neutral `@repo/application/api` facade once at startup and mounts HTTP transport adapters alongside existing legacy routes.

## Public entry points

- `/api`: HTTP API runtime, started by `src/index.ts`.
- `/web`: not applicable; this application does not ship browser UI.

## Organization API

The authenticated Organization transport is mounted at `/api/v1/organizations`. It exposes Organization discovery and directory reads, membership role changes/removals, ownership transfer, invitation issue/revoke and verified-email invitation acceptance. Actor identity is derived from a Supabase-verified bearer token inside the application authentication port. Request bodies cannot supply actor IDs or authorization roles.

The API runtime reuses one PostgreSQL persistence adapter and one fully registered application instance for the lifetime of the process. Startup awaits asynchronous module registration before mounting routes; a failed registration closes the owned PostgreSQL pool and aborts startup. Organization routes do not perform direct SQL.

### HTTP operations

- `GET /api/v1/organizations` — list Organizations for the authenticated actor.
- `GET /api/v1/organizations/:organizationId` — load the scoped member directory and, for Owners/Admins, pending invitations.
- `PATCH /api/v1/organizations/:organizationId` — rename an Organization using an optimistic-concurrency timestamp; Owners/Admins only.
- `POST /api/v1/organizations/:organizationId/members/:userId/role` — compare-and-change a member role.
- `DELETE /api/v1/organizations/:organizationId/members/:userId` — remove a member using the expected current role.
- `POST /api/v1/organizations/:organizationId/ownership` — transfer ownership.
- `POST /api/v1/organizations/:organizationId/invitations` and `DELETE /api/v1/organizations/:organizationId/invitations/:invitationId` — issue and revoke invitations.
- `POST /api/v1/organizations/invitations/accept` — accept an invitation using provider-verified email identity.

All routes require a bearer access token. Mutation payloads are strict and reject extra identity or authorization fields. Application errors are translated to stable HTTP status classes; persisted-row integrity failures remain server errors.


 
- POST /api/v1/organizations — create a non-personal Organization; the authenticated creator becomes its initial Owner.
- DELETE /api/v1/organizations/:organizationId — delete an Organization as its current Owner, provided it is not Personal and has no dependent Workspaces.


## HTTP process shutdown

The API process handles SIGTERM and SIGINT through a shared, idempotent HTTP shutdown lifecycle. It stops accepting new connections, closes idle keep-alive connections, and allows active requests to complete. Connections still active after `HTTP_SHUTDOWN_TIMEOUT_MS` (default 15 seconds; accepted range 1–120 seconds) are force-closed. Shutdown failures set a non-zero process exit code. After HTTP draining completes, the API runtime closes the PostgreSQL pool it created during composition. Shutdown follows HTTP server close → database pool close.

 
## Process health probes

- `GET /livez` is a liveness probe. It returns HTTP 200 while the process can serve the probe.
- `GET /readyz` is a readiness probe. It returns HTTP 200 while the process accepts traffic and HTTP 503 as soon as SIGTERM/SIGINT shutdown begins. Readiness remains false for the rest of the process lifetime, allowing an orchestrator to remove the instance from service before connection draining completes.


### Organization route identifier validation

Organization, member and invitation path identifiers are validated as UUIDs at the HTTP boundary before application or persistence access. Malformed identifiers return stable HTTP 400 errors (`INVALID_ORGANIZATION_ID`, `INVALID_ORGANIZATION_MEMBER_ID` or `INVALID_ORGANIZATION_INVITATION_ID`) rather than surfacing as PostgreSQL UUID-cast failures. This applies uniformly to directory, membership, ownership, metadata, deletion and invitation routes.


Organization member-directory search accepts terms up to 320 characters, matching the provider email field's maximum length. Persisted-role checks and all directory/profile/invitation reads run under a single transaction that holds parent and actor-membership locks for the duration of the response.


## Dedicated invitation-delivery maintenance process

The API and invitation workers must run as separate processes. Starting the
worker in every API replica would multiply queue polling and provider traffic.

Build and start the dedicated worker:

```sh
pnpm start:maintenance
```

For local development, use `pnpm dev:maintenance`.

The worker requires `DATABASE_URL`,
`SECRET_ENCRYPTION_KEYRING_JSON`,
`INVITATION_DELIVERY_GATEWAY_URL` and
`INVITATION_DELIVERY_GATEWAY_TOKEN`. Inject these values from a deployment
secret manager; never commit them. The keyring JSON contains `activeKeyId`
and a `keys` object of canonical unpadded base64url 32-byte keys. Retain
historical keys while live invitation ciphertext or leased deliveries may
still reference them.

The keyring's `activeKeyId` is the maintenance process's encryption source
of truth. The API health endpoint currently receives its active key identifier
through `SECRET_ENCRYPTION_ACTIVE_KEY_ID`; keep it equal to the keyring's
`activeKeyId` until the health endpoint uses a shared non-secret
configuration source.

The gateway must deduplicate requests by the `Idempotency-Key` header and
must not log invitation tokens or bearer credentials. A successful response
means gateway acceptance, not inbox delivery.

The process supervises three independent bounded workers: invitation delivery,
Organization/Workspace invitation expiry, and invitation ciphertext key rotation.
Expiry runs on its own 60-second default poll interval; its batch and supervisor
policy can be configured independently from delivery and rotation.

SIGTERM and SIGINT stop all worker supervisors before PostgreSQL is closed
and in-memory key material is zeroized. A terminal worker failure also
initiates coordinated shutdown. Deploy at least one dedicated worker process,
monitor its exit status and the authenticated `GET /internal/ops/health`
endpoint, and use a conservative key-retirement procedure. Unknown live ciphertext envelopes
are surfaced as a critical operational-health signal and must be investigated;
they are not evidence that historical keys are safe to remove.

This is an executable integration boundary, not a bundled email provider or
managed KMS/HSM implementation. Production readiness still requires an
approved gateway, secret-manager injection, key-retirement procedure and
deployment-level verification.


## Dual-format credential reads

The API now resolves both persisted credential formats for runtime vault access and private deployed-workflow authentication. Versioned AES-256-GCM envelopes are parsed strictly and decrypted with authenticated context bound to the owning user and immutable row ID. Historical `iv:tag:hex` ciphertext is supported only through the read-only legacy decryptor. Malformed or unsupported JSON-shaped envelopes fail closed; they are never retried as legacy ciphertext. The deployed-execution service requires this reader as an explicit dependency and no longer falls back to the legacy process-key decrypt helper. The shared `VaultService` likewise requires an injected decoder; callers cannot silently select legacy decryption by omitting the dependency. Every non-API consumer of either credential store must compose the same dual-format contract before versioned writes or rewrap are enabled.

Configure `SECRET_ENCRYPTION_KEYRING_JSON` with the active and retained historical v1 keys, and keep the historical `ENCRYPTION_KEY` available while legacy rows remain. The keyring must be injected from a deployment secret manager. The API closes its in-memory keyring during graceful shutdown and zeroizes each caller-owned legacy key copy after use. Versioned writes are available behind `SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS=true`; leave the flag unset during rolling deployment until every reader has been upgraded. The dedicated database rewrapper remains a separate operation and must not run until dual-format readers are deployed everywhere. Do not remove the historical key until both stores and all external copies have been inventoried and migrated.


## Bounded legacy credential rewrap

The API package provides a dedicated, one-shot migration executable. Build the workspace, review the legacy and versioned key configuration, then run:

```sh
pnpm --filter backend start:secret-rewrap
```

The command requires DATABASE_URL, ENCRYPTION_KEY (the historical 32-byte hexadecimal key), and SECRET_ENCRYPTION_KEYRING_JSON (the active and retained v1 keyring). Set LEGACY_SECRET_REWRAP_BATCH_SIZE to an integer from 1 through 500; the default is 50. Opaque nrn_live_ vault values are deliberately excluded unless LEGACY_SECRET_REWRAP_OPAQUE_VAULT=true is explicitly set.

Each batch locks bounded candidate rows with FOR UPDATE SKIP LOCKED, decrypts and encrypts inside the same transaction, and updates only the exact row/value selected. A failed decrypt, encryption, or persistence operation rolls back the entire batch. Re-run the command to resume; rows already carrying v1 envelopes are not selected again. The command stops rather than spinning if concurrent locks or an anomalous backlog prevent progress. Output contains aggregate counts only.

The inventory reports legacy ciphertext, v1 envelopes, opaque vault credentials and unclassified values separately. This operation does not inventory backups, WAL, replicas, exports or runtime caches, and it does not authorize removal of the historical key. Keep dual-format readers and both key domains available until those external copies have been independently assessed.

## Versioned vault and deployment credential writes

API instances always support dual-format reads when `SECRET_ENCRYPTION_KEYRING_JSON` and the historical `ENCRYPTION_KEY` are configured. New writes remain on the historical AES-GCM format during a rolling deployment unless `SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS=true` is explicitly set. This prevents a new replica from writing a v1 envelope that an older replica cannot read.

Rollout sequence:

1. Deploy the dual-format reader to every API replica while leaving the write flag unset.
2. Verify all replicas are healthy and old instances have drained.
3. Confirm the active versioned keyring and historical key are configured on every reader.
4. Enable `SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS=true` for the API deployment.
5. Monitor credential decryption errors and the aggregate legacy/v1 inventory before scheduling bounded rewrap.

Vault and deployment writes generate the immutable row UUID before encryption and bind the envelope's authenticated context to that UUID and owner. The database insert persists the same UUID. The flag is not a substitute for deployment-wide coordination: do not enable it until every process that may read these rows supports v1 envelopes. Keep historical key material available until all legacy rows and external copies have been inventoried and retired under an approved procedure.

## GitHub App installation verification and webhooks

The API exposes an authenticated installation-association operation at
`POST /api/v1/organizations/:organizationId/github/installation/verify`.
The request body contains only the numeric `installationId`; the API verifies
installation identity and Organization account metadata using a short-lived
GitHub App JWT before asking the application layer to authorize and persist the
Organization association. User installations are rejected. The App private key
is server-only and installation access tokens are not returned by this flow.

GitHub installation lifecycle deliveries are accepted at
`POST /api/v1/github/webhooks`. This route is mounted before Express JSON
parsing, verifies `X-Hub-Signature-256` over the original raw bytes, and then
validates the event, delivery ID and installation payload before dispatch.
Configure `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, and
`GITHUB_APP_WEBHOOK_SECRET` through the deployment secret manager. The
webhook secret must contain at least 32 non-padded characters. An unset or
empty webhook secret leaves the endpoint disabled and returns HTTP 503; weak
non-empty secrets fail application startup. Never commit production values.

The installation verification endpoint requires a Supabase bearer access token
and an Organization owner/admin. A successful provider lookup alone does not
authorize association: the application registration adapter enforces the
Organization membership and global installation-identity constraints.

Installation repository discovery is available at
`GET /api/v1/organizations/:organizationId/github/installation/:installationId/repositories`.
The route first re-verifies the installation against the GitHub App and repeats
the Organization association operation, which enforces the caller's current
Owner/Admin authorization and installation-to-Organization uniqueness before
repository data is returned. The provider exchanges its App JWT for a
short-lived installation access token, paginates the installation's repository
list in bounded pages, validates the provider response shape, and returns only
repository metadata (ID, owner, full name, HTTPS URL, default branch, privacy,
and archived state). Access tokens remain inside the provider adapter and are
never returned to the API caller. This is repository discovery, not yet Project
binding: branch/path selection and persisted connection remain a separate
verified operation.

### Project GitHub repository connection

- `POST /api/v1/organizations/:organizationId/projects/:projectId/github/connection` — connect a Project to a repository available to the specified active GitHub App installation.
- The strict request body contains `installationId`, `repositoryId`, `branch`, and a relative `assemblyPath`.
- The API re-verifies the installation and its Organization association, discovers repositories from the installation (never trusting browser-supplied repository names or URLs), rejects repositories outside that installation or archived repositories, and verifies the selected branch through GitHub before calling the application operation.
- The persistence adapter independently enforces Project workspace-admin and Organization Owner/Admin authorization, active installation state, and installation-to-Organization ownership. Repository identity fields are populated exclusively from verified GitHub metadata.
- Successful requests return the persisted Project GitHub binding. Invalid repository or branch selections are rejected before persistence.


Project connection settings can be changed without replacing the repository binding:

- `PATCH /api/v1/organizations/:organizationId/projects/:projectId/github/connection/configuration`
- Strict request body: `expectedSyncRevision`, `branch`, and relative `assemblyPath`.
- The route reloads the binding, checks the Organization scope and expected revision, re-verifies the installation, confirms the exact repository is still granted to that installation, and verifies the selected branch with GitHub.
- The persistence update is restricted to the existing repository identity, requires Workspace-admin and Organization Owner/Admin authority, an active installation, a matching sync revision, and a non-running synchronization state.
- A successful update increments `syncRevision`, records the newly verified remote branch HEAD as the new base, clears the previous Project revision checkpoint and conflict/error state, and requires the next synchronization to reconcile against that exact remote commit. This avoids treating a populated branch as empty. A running synchronization cannot be reconfigured; stale revisions receive HTTP 409.


Initial repository connection records the server-verified selected-branch HEAD as `lastSyncedCommitSha` (the remote base only; no Project revision is marked synchronized). The first sync can therefore compare against the actual repository state instead of assuming the branch is empty.


### GitHub repository commit and comparison provider operations

The GitHub App provider now exposes two remote operations for the Project
synchronization implementation:

- commitFiles verifies that the selected branch still points at the caller's
  expected base SHA, creates file blobs and a tree based on that exact commit,
  creates a child commit, and advances the branch reference with
  force: false. A changed base or non-fast-forward ref update is surfaced as
  GITHUB_REMOTE_HEAD_CHANGED; callers must reconcile rather than overwrite
  concurrent remote work.
- compareCommits uses GitHub's compare endpoint and returns ahead/behind
  counts, merge-base SHA, and the number of file entries returned by GitHub.

Both operations exchange an installation token internally and never return it.
Commit input is bounded and validated before credential exchange: file count,
message length, unique relative paths, path traversal, branch refs, repository
identity, and full commit SHAs are checked. GitHub's compare endpoint limits
the file list it returns; filesChanged therefore represents the returned
comparison file entries, while ahead/behind counts and merge base remain the
authoritative divergence indicators.

These provider capabilities do not themselves start or retry Project sync jobs.
The external workflow runtime remains responsible for durable execution and
retry policy; the application must continue to fence state transitions with
the persisted sync revision and expected remote head.


The commit writer also re-reads the selected branch immediately before its
non-forced ref update and aborts if the head changed while blobs, tree, and
commit were being constructed. GitHub's REST ref update does not expose an
expected-SHA compare-and-swap parameter, so this second check narrows the
concurrency window but is not a server-side atomic CAS; the non-forced update
remains the final fast-forward protection. Commit payload validation rejects
Git metadata paths and bounds each UTF-8 file payload to 5 MB.
