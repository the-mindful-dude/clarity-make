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
