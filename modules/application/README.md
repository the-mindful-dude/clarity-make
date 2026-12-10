# Application

The application module is the composition boundary between domain modules and
infrastructure implementations. It owns browser/server application facades and
coordinates public domain registrations through core contracts.

## Public exports

- `@repo/application`: generic application composition contracts.
- `@repo/application/client`: browser-safe composition and web facade contracts.
- `@repo/application/web`: browser-safe authentication and remote application operations.
- `@repo/application/server`: server-side composition and request-scoped authentication facade.
- `@repo/application/api`: server-side API application facade and transport-independent API contracts.

The web facade composes the authentication and projects modules. It exposes
normalized authentication/session use cases, the authentication module's
framework-neutral session controller, and typed workflow, workspace,
execution, secret, and workflow-template HTTP operations through the core
`ApiTransport` port. It also exposes stable query keys, framework-neutral query
descriptors, an in-process event bus, and realtime broadcast/database-change
subscriptions through a core-owned subscriber port. The in-process bus is not
a durable or cross-tab realtime transport. Browser broadcast and database-change
subscriptions are exposed through a separate core-owned realtime subscriber
port. The host composition root injects the selected authentication and
realtime implementations; this facade does not choose a provider.

The server facade accepts a provider-neutral server-session implementation and
returns normalized authentication operations. The API facade accepts a verified
access-token authenticator, realtime transport, and workflow-list reader through
provider-neutral contracts. It exposes normalized authentication operations,
workflow and workflow-runtime publishers, and session-scoped workflow listing and creation (including template-based creation), workflow duplication, deletion, metadata updates, node insertion, graph/graph-state reads and graph writes, plus owner-scoped workflow execution-history reads and workspace listing, mutation, and workflow workspace-assignment operations. The current graph writer preserves the existing sequential graph-then-global-variable persistence order; the two writes are not a single atomic transaction. Runtime event sinks receive scoped publishers rather than raw transports.
API services call these facade operations rather than selecting or importing
provider-specific transports or repositories. The API host composition root
selects the current adapters and injects the workflow reader. Supabase SDK
clients and types remain behind core adapters. Next.js redirects, route guards,
and cookie storage remain in the web shell.

The web facade can additionally receive an optional provider-neutral Capability catalogue reader from the host and exposes stable search/detail query descriptors to editor consumers. The facade does not choose the reader's API or persistence implementation; the host supplies that adapter when available.

This is an incremental migration. Domain query/state ownership and remaining
feature behavior continue to move into their owning modules in later work.

## Dependency rules

Application composition may depend on public domain registration contracts and
core contracts. It must not contain vendor-specific infrastructure code or
duplicate domain policy. Web routes and providers should call the facade rather
than importing legacy API or authentication packages directly.

## Error handling

Transport and authentication failures are returned as typed `Result` errors.
Access tokens are passed per request and are not stored by the facade. The
facade does not infer tenant identity or authorization from client-supplied
data.
