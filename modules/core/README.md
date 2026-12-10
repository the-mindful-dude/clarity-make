# @repo/core

Domain-neutral contracts and runtime primitives shared by Clarity product modules.

## Public entry points

- `@repo/core/client`: browser-safe result, actor/request context, event, and port-token contracts.
- `@repo/core/server`: common contracts plus port registry, event bus factory, module registry, and module runtime.
- `@repo/core`: browser-safe common contracts only.

## Responsibilities

Defines stable Result/error types, trusted actor/request context, typed versioned events, port tokens/registry, generic module registration, and the domain-neutral API transport port. Its server entry point adapts the technical API client package. Core must remain domain-neutral; do not add organization, project, Assembly, or provider-specific policy.

## Tests

Contract tests live in `tests/` and run in the repository Vitest modules project.
