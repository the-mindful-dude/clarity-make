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
- Register the authentication service with application composition.
- Expose request-scoped server operations without leaking vendor SDK types.

Supabase browser/server implementations live in `@repo/core/client` and
`@repo/core/server`. Next.js route guards, redirects, and cookie storage remain
host-framework concerns in the web shell.

## Security boundary

Only access tokens and normalized identity metadata are exposed. The module
does not infer organization tenancy or authorize project/workspace operations.
Verified server principals and tenant permissions are resolved separately.
