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
- Build an immutable authorization snapshot from verified identity and a trusted server-side membership reader.
- Keep organization/workspace role names opaque to core; domain modules retain role-to-action policy ownership.

Supabase browser/server implementations live in `@repo/core/client` and
`@repo/core/server`. The authentication session controller is framework-neutral; React providers
subscribe to its snapshots rather than owning session state. Next.js route
guards, redirects, and cookie storage remain host-framework concerns in the web
shell.

## Security boundary

Authentication proves identity; it does not prove tenant access. The
server-only authorization-context resolver accepts only a verified principal
and reads memberships through an injected trusted server-side reader. It
rejects mismatched actors, duplicate resource memberships, malformed roles,
and invalid parent-resource references. An authenticated user with no
memberships receives an empty authorization snapshot, not an implicit tenant.

Never populate membership context from request bodies, Supabase user metadata,
or unverified token claims. Core stores opaque resource/role facts; the
organization and workspace modules remain responsible for role semantics.
No persistence reader is implemented here: tenant membership persistence and
the trusted database adapter remain gated by FND-031.
