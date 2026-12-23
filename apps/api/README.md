# API application

Express API runtime for Clarity Make. The process composes the provider-neutral `@repo/application/api` facade once at startup and mounts HTTP transport adapters alongside existing legacy routes.

## Public entry points

- `/api`: HTTP API runtime, started by `src/index.ts`.
- `/web`: not applicable; this application does not ship browser UI.

## Organization API

The authenticated Organization transport is mounted at `/api/v1/organizations`. It exposes Organization discovery and directory reads, membership role changes/removals, ownership transfer, invitation issue/revoke and verified-email invitation acceptance. Actor identity is derived from a Supabase-verified bearer token inside the application authentication port. Request bodies cannot supply actor IDs or authorization roles.

The API runtime reuses one PostgreSQL persistence adapter and one composed application instance for the lifetime of the process. Organization routes do not perform direct SQL.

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


### Organization directory filters

GET /api/v1/organizations/:organizationId accepts optional memberSearch, memberRole, invitationSearch, and invitationRole query parameters. Search terms are trimmed, bounded, case-insensitive literal substrings; role values are strict enums. Member display-name search is available to all Organization members, while verified-email matching and pending-invitation filtering remain restricted to persisted Owners/Admins. Search is applied before keyset pagination without changing the independent cursor contracts.
