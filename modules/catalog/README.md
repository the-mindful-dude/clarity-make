# @repo/catalog

Owns the vendor-neutral catalogue index and publication lifecycle for discoverable Capability releases. Catalogue records reference a visual Capability ID and semantic version as opaque identifiers; this module does not import or implement Capability, Project, or Assembly domain rules.

## Public surface

- Root — catalogue entry contracts, lifecycle operations, query descriptors, and module registration.
- Client — browser-safe catalogue read/query contracts.
- Server — catalogue publication operations and registration.

## Boundaries

- Publication requires an explicit trusted publisher authority supplied by a server-side adapter. User metadata and Capability trust labels are not authorization.
- Published records are immutable; a new version is a new catalogue record.
- This module does not resolve Neuron runtime references or interpret Capability schemas.
- Assembly nesting, subassemblies, flattening, expansion, and wrapper Capabilities are not supported.

## Verification

Run workspace build, typecheck, architecture boundary checks, and Vitest.
