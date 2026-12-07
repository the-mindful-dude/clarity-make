# Authentication

Owns authentication/session use cases and exposes them through core-owned,
vendor-neutral ports. The module does not import Supabase SDK packages.

## Public exports

- `@repo/authentication`: authentication service contract and module registration.
- `@repo/authentication/client`: browser-safe authentication service exports.
- `@repo/authentication/server`: server-safe authentication contracts and use cases.

## Responsibilities

- Read the current session and access token through the core session-provider port.
- Start supported OAuth flows and sign out through the provider port.
- Subscribe to normalized session lifecycle events.
- Own session loading, snapshot publication, stale-read protection, sign-in/sign-out transitions, and listener lifecycle in a framework-neutral controller.
- Register the authentication service with application composition.
- Expose request-scoped server operations without leaking vendor SDK types.

Supabase browser/server implementations live in `@repo/core/client` and
`@repo/core/server`. The authentication session controller is framework-neutral; React providers
subscribe to its snapshots rather than owning session state. Next.js route
guards, redirects, and cookie storage remain host-framework concerns in the web
shell.

## Security boundary

Only access tokens and normalized identity metadata are exposed. The module
does not infer organization tenancy or authorize project/workspace operations.
Verified server principals and tenant permissions are resolved separately.
