# @repo/core

Domain-neutral contracts and runtime primitives shared by Clarity product modules.

## Public entry points

- `@repo/core/client`: browser-safe result, actor/request context, event, port-token, API transport, authentication, and persistence contracts.
- `@repo/core/server`: common contracts plus port registry, event bus factory, module registry, module runtime, and server-only technical adapters.
- `@repo/core`: browser-safe common contracts only.

## Responsibilities

Defines stable Result/error types, trusted actor/request context, typed versioned events, port tokens/registry, generic module registration, and domain-neutral transport/authentication adapter contracts. Its server entry point adapts the technical API client and Supabase authentication packages. Provider-specific SDK details stay inside server adapters. Core must remain free of product-domain policy.

## Tests

Contract tests live in `tests/` and run in the repository Vitest modules project. Provider adapters use injectable interfaces so their contract tests do not require live credentials.
