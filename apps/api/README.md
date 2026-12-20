# API application

Express API runtime for Clarity Make. The process composes the provider-neutral `@repo/application/api` facade once at startup and mounts HTTP transport adapters alongside existing legacy routes.

## Public entry points

- `/api`: HTTP API runtime, started by `src/index.ts`.
- `/web`: not applicable; this application does not ship browser UI.

## Organization API

The authenticated Organization transport is mounted at `/api/v1/organizations`. It exposes Organization discovery and directory reads, membership role changes/removals, ownership transfer, invitation issue/revoke and verified-email invitation acceptance. Actor identity is derived from a Supabase-verified bearer token inside the application authentication port. Request bodies cannot supply actor IDs or authorization roles.

The API runtime reuses one PostgreSQL persistence adapter and one composed application instance for the lifetime of the process. Organization routes do not perform direct SQL.
