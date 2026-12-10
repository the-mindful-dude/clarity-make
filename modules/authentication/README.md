# @repo/authentication

Owns the Clarity authentication domain contract. Provider-specific Supabase clients remain behind core adapters; this module does not import provider packages.

## Public entry points

- `@repo/authentication/client`: browser-safe authentication input and port contracts.
- `@repo/authentication/server`: client contracts plus the module registration descriptor.
- `@repo/authentication`: browser-safe common contracts.

## Contract and dependencies

The `AuthenticationPort` accepts credentials and trusted `RequestContext`, returning `Result<ActorContext>`. Concrete provider integration is injected through the port. This module depends only on `@repo/core`, not on peer modules or workspace/provider packages.

## Tests

Composition is covered by application integration tests under `modules/application/tests/`.
