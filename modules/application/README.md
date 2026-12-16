# @repo/application

The only composition root for product domain modules and the stable app-facing facade.

## Public entry points

- `@repo/application/web`: browser-safe facade contract for the Next.js shell.
- `@repo/application/api`: server-side composition factory and API application contract.
- `@repo/application/client`: browser-safe facade contract.
- `@repo/application/server`: server-side facade and composition factory.
- `@repo/application`: browser-safe common facade types only.

## Responsibilities

Registers public domain module descriptors through `@repo/core`, binds injected authentication, persistence, project-access and workspace-access ports, bridges the generic actor-context-established event, and exposes the web/API application facades without provider implementation details. Application composition owns wiring, not domain policy. Domain modules do not import one another.

## Dependencies

Depends on `@repo/core`, `@repo/authentication`, and `@repo/projects` through public package exports.

## API membership operations

The server-only API facade authenticates each Organization membership command, resolves the actor's current Organization role from persisted membership, and then invokes the Organization membership service. It exposes role changes, member removal, and ownership transfer. Actor identity and authorization role are never accepted from request payloads. Expected-role predicates remain a concurrency guard, not authorization evidence. Invitation delivery/acceptance and Workspace membership commands are not yet exposed by this facade.

## Tests

Integration tests prove that two independent domain modules register through core and exchange context through a versioned core event without a sibling-module import.
