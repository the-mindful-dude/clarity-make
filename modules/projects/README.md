# @repo/projects

Owns project-facing contracts and PostgreSQL access to workflow-backed projects. The project read adapter is constrained by the authenticated actor's persisted Workspace membership scope; project-specific persistence, revisions and remaining use cases continue under FND-022/FND-023.

## Public entry points

- `@repo/projects/client`: browser-safe project summary and access-port contracts.
- `@repo/projects/server`: client contracts, module registration, event projection wiring and `createPostgresProjectAccessAdapter`.
- `@repo/projects`: browser-safe common contracts.

## Contract and dependencies

The `ProjectAccessPort` returns accessible project summaries for a trusted `ActorContext`. The PostgreSQL adapter reads the existing `workflows` table, returns workflow IDs/names/workspace IDs, and uses a parameterized `ANY($1::uuid[])` scope predicate. It validates actor/scope inputs and decoded rows, bounds scope size, rejects duplicate or malformed Workspace IDs, and sanitizes persistence failures. It does not treat workflow creator ownership as a replacement for Workspace membership. The module may observe the core actor-context-established event through the core event bus; it does not import authentication. It depends only on `@repo/core`.

## Tests

Adapter contract tests cover Workspace scope enforcement, malformed scope/rows and sanitized persistence failures under `modules/projects/tests/`. Application integration coverage verifies the default PostgreSQL adapter is wired into composition and receives only persisted Workspace IDs.

## Workspace access boundary

Project summaries include their `workspaceId`. The application composition root
resolves allowed Workspace IDs from the authenticated actor's persisted
Workspace memberships and supplies that scope to `ProjectAccessPort`. Project
repositories must constrain their query to those Workspace IDs. The
application facade also filters returned summaries against the same trusted
Workspace ID set as a defense-in-depth boundary. Organization Owner/Admin
status without Workspace membership is not sufficient to list Project content.
