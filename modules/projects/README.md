# @repo/projects

Owns project-facing contracts. This first slice establishes the typed access port; persistence, revisions, and project use cases will be extracted in FND-022/FND-023.

## Public entry points

- `@repo/projects/client`: browser-safe project summary and access-port contracts.
- `@repo/projects/server`: client contracts plus module registration and event projection wiring.
- `@repo/projects`: browser-safe common contracts.

## Contract and dependencies

The `ProjectAccessPort` returns accessible project summaries for a trusted `ActorContext`. The module may observe the core actor-context-established event through the core event bus; it does not import authentication. It depends only on `@repo/core`.

## Tests

Composition and event hand-off are covered by application integration tests under `modules/application/tests/`.
