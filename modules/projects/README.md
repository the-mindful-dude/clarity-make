# Projects

The projects module owns project-domain invariants and the public registration
contract. It defines project identity, metadata, lifecycle status, creation,
revision updates, and optimistic revision-conflict behavior.

## Public exports

- `@repo/projects`: domain contracts and module registration.
- `@repo/projects/client`: browser-safe domain contracts and registration.
- `@repo/projects/server`: server-side domain contracts and registration.

## Exposed contracts

The module exports `Project`, `ProjectId`, `ProjectStatus`,
`CreateProjectInput`, `ReviseProjectInput`, `ProjectError`,
`ProjectsDomain`, `projectsDomain`, `projectsDomainPort`, and
`projectsModule`.

## Dependency rules

The projects module depends only on core contracts. It does not import peer
domain modules, persistence packages, authentication SDKs, or application
frameworks. Authorization and tenant ownership must be enforced by trusted
application and infrastructure boundaries.
