# Projects

The projects module owns project identity, metadata, lifecycle status, creation,
revision updates, and optimistic revision-conflict behavior.

## Public exports

- `@repo/projects`: domain contracts and registration.
- `@repo/projects/client`: browser-safe contracts, query keys/options, and mutations.
- `@repo/projects/server`: server-side domain contracts and registration.

The module exports `Project`, `ProjectId`, `ProjectStatus`,
`CreateProjectInput`, `ReviseProjectInput`, `ProjectError`,
`ProjectsDomain`, `projectsDomain`, `projectsDomainPort`, `projectsModule`,
`ProjectsQueryRepository`, `projectQueryKeys`, `createProjectQueryOptions`,
and `createProjectMutationOptions`.

Query descriptors are structurally compatible with TanStack Query; the
application supplies repository implementations and owns the QueryClient.
Persistence and authorization remain at trusted application/server boundaries.
