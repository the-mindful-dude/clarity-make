# Assemblies

The assemblies module owns revisioned Clarity Assembly drafts and editor-only
canvas layout. Source is retained as an opaque JSON-safe document; this module
does not interpret execution semantics, compile graphs, flatten subassemblies,
or emulate Neuron behavior. Neuron remains authoritative for Assembly builds.

## Public exports

- `@repo/assemblies`: draft domain, canvas-layout contracts, registration.
- `@repo/assemblies/client`: browser-safe contracts and query keys/options.
- `@repo/assemblies/server`: server-side contracts and registration.

Assembly source revisions and canvas-layout revisions are independent. Query
descriptors are structurally compatible with TanStack Query; the application
supplies repository implementations and owns the QueryClient lifecycle.
Persistence and authorization remain at trusted application/server boundaries.

No nested Assembly/subassembly composition, compile-time expansion, flattening,
or execution emulation is implemented. Those remain blocked on native Neuron
support and a separate architecture review.
