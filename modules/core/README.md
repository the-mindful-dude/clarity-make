# Core

The core module contains domain-neutral contracts shared by Clarity modules and
the application composition layer. It owns typed results, identifiers, trusted
request/authorization context shapes, ports, the port registry, event envelopes,
and module registration contracts.

## Public exports

- `@repo/core`: shared contracts and registration primitives.
- `@repo/core/client`: browser-safe HTTP and realtime transport ports/adapters.
  The HTTP adapter uses the Fetch API; the realtime adapter accepts an injected
  Supabase-compatible broadcast client without exposing SDK types.
- `@repo/core/server`: server-side contracts, Supabase access-token verification,
  and a Supabase-backed realtime publisher.

The server authentication adapter verifies the access token remotely and
returns the verified actor subject only. Tenant membership and permissions
must be resolved by separate trusted server-side authorization logic.

The HTTP transport centralizes safe relative-URL construction, bearer-token
placement, response decoding, and stable transport errors. It deliberately
returns HTTP status separately from transport success so application code
retains ownership of protocol and business semantics.

The realtime transport centralizes broadcast delivery and maps provider
failures to a stable error contract. It does not define event ordering,
durability, replay, or authorization policy. The server singleton uses the
configured Supabase API client with the anon key; it does not bypass RLS or
replace resource-level authorization.

## Persistence boundary

A production persistence adapter is not yet exposed. The current database
schema is user-owned (`user_id`) and has no organization or membership model.
The legacy `workflow_versions` table stores `version_number` history, but it
does not enforce a unique workflow/version pair or an atomic expected-revision
update. The current repository helpers insert versions directly and read the
latest version by workflow ID; this is history, not concurrency control.
Mapping it to the target tenant-scoped project repository would falsely imply
authorization and concurrency guarantees the schema does not enforce. That
adapter remains blocked until the ownership model and atomic revision migration
are implemented.

## Dependency rules

Core contracts remain vendor-neutral. Workspace package imports are permitted
only inside core adapter implementations. Domain policy belongs in its owning
domain module, not here.
