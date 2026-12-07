# Core

The core module contains domain-neutral contracts shared by Clarity modules and
the application composition layer. It owns typed results, identifiers, trusted
request/authorization context shapes, ports, the port registry, event envelopes,
and module registration contracts.

## Public exports

- `@repo/core`: browser-safe contracts and registration primitives.
- `@repo/core/client`: the browser-safe contract surface; does not load vendor
  SDKs or server adapters.
- `@repo/core/server`: server-side contracts plus the Supabase access-token
  verifier adapter.

The server adapter verifies the access token remotely and returns the verified
actor subject only. Tenant membership and permissions must be resolved by
separate trusted server-side authorization logic.

## Dependency rules

Core contracts remain vendor-neutral. Workspace package imports are permitted
only inside core adapter implementations. Domain policy belongs in its owning
domain module, not here.
