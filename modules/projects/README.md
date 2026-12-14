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

## Workspace access boundary

Project summaries include their `workspaceId`. The application composition root
resolves allowed Workspace IDs from the authenticated actor's persisted
Workspace memberships and supplies that scope to `ProjectAccessPort`. Project
repositories must constrain their query to those Workspace IDs. The
application facade also filters returned summaries against the same trusted
Workspace ID set as a defense-in-depth boundary. Organization Owner/Admin
status without Workspace membership is not sufficient to list Project content.
