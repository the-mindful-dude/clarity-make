# @repo/capabilities

Owns Clarity's visual Capability definition contract: versioned catalogue-facing identity, input/output JSON Schema documents, publisher trust metadata, and an explicit Neuron runtime reference.

The visual Capability ID is distinct from the Neuron runtime reference. This module does not resolve runtime packages, compile Assemblies, execute capabilities, or interpret schema documents. Neuron remains authoritative for runtime resolution and execution semantics.

## Public surface

- Root — domain types, definition factory, and module registration.
- Client — browser-safe domain contracts.
- Server — server-side domain contracts and registration.

## Boundaries

- Trust metadata is descriptive evidence, not an authorization decision. Trusted publisher verification must come from a server-side authority.
- JSON Schema documents are preserved as JSON-safe opaque documents; this module does not implement a second schema validator.
- No Assembly nesting, subassembly, flattening, expansion, or wrapper-Capability behavior is defined.

## Verification

Run the workspace build, typecheck, architecture boundary checks, and Vitest suite.
