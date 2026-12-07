# Application

The application module is the composition boundary between domain modules and
infrastructure implementations. It owns web/API application facades and
coordinates public domain registrations through core contracts.

## Public exports

- `@repo/application`: generic application composition contracts.
- `@repo/application/client`: browser-safe composition and web facade contracts.
- `@repo/application/server`: server-side composition contracts.
- `@repo/application/web`: browser-safe web application operations.

The web facade currently exposes the projects domain and typed workflow/workspace
HTTP operations through the core `ApiTransport` port. It does not yet represent
the complete application surface: authentication, Assembly authoring, execution,
catalogue, and other legacy operations remain to be migrated in subsequent
vertical slices.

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
