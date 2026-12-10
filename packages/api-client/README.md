# @repo/api-client

A domain-neutral HTTP transport client. It owns request mechanics only; endpoint/domain behavior belongs in product modules and application composition.

## Public entry points

- `@repo/api-client/client`: browser-safe transport contract and factory.
- `@repo/api-client/server`: same transport contract for server-side callers.
- `@repo/api-client`: browser-safe common exports.

## Behavior

- Requires an explicit base URL; it does not read application environment variables at module load.
- Supports injected access-token retrieval and an injectable Fetch implementation.
- Restricts requests to the configured origin.
- Returns typed success/error results, including status and retryability metadata.
- Does not know about workflows, projects, organizations, Supabase, or database schemas.

Core owns the application-facing `ApiTransportPort` and wraps this package in a replaceable adapter.
