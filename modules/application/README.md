# Application

The application module is the composition boundary between domain modules and
infrastructure implementations. It owns web/API application facades and
coordinates public domain registrations through core contracts.

## Public exports

- `@repo/application`: generic application composition contracts.
- `@repo/application/client`: browser-safe composition and web facade contracts.
- `@repo/application/server`: server-side composition contracts.
- `@repo/application/web`: browser-safe web application operations.

The web facade currently exposes the projects domain and typed workflow,
workspace, execution, secret, and workflow-template HTTP operations through
the core `ApiTransport` port. It also exposes stable query keys and
framework-neutral query descriptors. Its event API uses an in-process event
bus by default; it is not a durable or cross-tab realtime transport. A
production realtime subscription still requires a dedicated core port and
adapter.

This is an incremental migration, not yet the complete application surface.
Authentication/session ownership, Assembly authoring, and remaining feature
operations continue to move behind their owning modules and application
facades.

## Dependency rules

Application composition may depend on public domain registration contracts and
core contracts. It must not contain vendor-specific infrastructure code or
duplicate domain policy. Web routes and providers should call the facade rather
than importing the legacy API client directly.

## Error handling

Transport failures and unsuccessful HTTP status codes are returned as typed
`Result` errors. Access tokens are passed per request and are not stored by
the facade. The facade does not infer tenant identity or authorization from
client-supplied data.
