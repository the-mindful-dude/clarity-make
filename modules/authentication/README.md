# @repo/authentication

Owns the Clarity authentication domain contract. Provider-specific Supabase clients remain behind core adapters; this module does not import provider packages.

## Public entry points

- `@repo/authentication/client`: browser-safe authentication input and port contracts.
- `@repo/authentication/server`: client contracts plus the module registration descriptor.
- `@repo/authentication`: browser-safe common contracts.

## Contract and dependencies

The `AuthenticationPort` is an alias of the provider-neutral authentication adapter contract in `@repo/core`. It accepts credentials and trusted `RequestContext`, returning `Result<ActorContext>`. This module depends only on `@repo/core`, not on peer modules or workspace/provider packages.

The concrete Supabase implementation is `createSupabaseAuthenticationAdapter` from `@repo/core/server`. It verifies access tokens with Supabase and returns only the verified user ID plus the request correlation ID; organization and workspace identity are not inferred until their trusted claim contract is established.

## Tests

The provider adapter has contract tests under `modules/core/tests/`; application composition is covered by integration tests under `modules/application/tests/`.
