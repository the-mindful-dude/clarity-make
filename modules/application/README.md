# Application

The application module is the composition boundary between infrastructure
implementations and domain module registrations. It validates module identity
and versions, registers modules against core ports, and exposes a typed
application container.

## Public exports

- `@repo/application`: generic application composition contracts.
- `@repo/application/client`: browser-safe composition contracts.
- `@repo/application/server`: server-side composition contracts.

The web and API facades are not yet implemented. Do not treat this generic
composition package as a substitute for those facades or import domain modules
directly from an application shell.

## Dependency rules

Application composition may depend on public domain registration contracts and
core contracts. It must not contain domain policy or vendor-specific
infrastructure code.
