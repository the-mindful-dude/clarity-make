# Architecture foundation handoff

## Objective

Establish the first production module packages, domain-neutral contracts, deterministic dependency checks, and a private engineering roadmap without exposing temporary task/phase identifiers in product-facing files.

## Branch and starting point

- Branch: feat/clarity-foundation-modules-neuron
- Starting commit: 251f06b131633370693662f5fc9b0f0e4f42dff2
- User explicitly authorized source edits and commit/push for this implementation.

## Implemented in this change

- Added the `modules/*` workspace and explicit ESM/type export maps for `@repo/core`, `@repo/projects`, and `@repo/application`. Each module now has a README and browser-safe `./client` plus server-side `./server` entry points.
- Added TypeScript composite projects and dependency references for core, projects, and application composition.
- Added core Result, branded identifier, request metadata, trusted actor/authorization context, access-decision, typed port registry, typed event-bus, and module-registration contracts.
- Added project-domain creation/revision invariants, stable error codes, optimistic revision checks, and public module registration.
- Added generic application composition with module identity/version validation and typed port resolution.
- Added module unit tests and composition tests demonstrating independent modules exchanging a versioned event over the core event-bus contract.
- Added a deterministic architecture boundary checker and negative tests for private exports, sibling imports, packages importing modules, server-only imports in client code, and dependency cycles.
- Renamed the public contract fixture and removed its task-specific names.
- Removed the task-specific root package script. CI invokes the fixture typecheck and Vitest command directly.
- Moved the engineering roadmap into this `.agents/` directory and removed public README/vision/architecture references to task and phase tracking.
- Configured CI to run on pushes to all branches, retaining pull-request checks against `main`.

## Verification status

- Implementation commits are pushed: `cab42f27d6fd6d7fc6ee3eed3f833d3e6c9b8648`, `feb2389723b61984390998527d4de6c7ca0559f4`, and `bf3dda49163dc0fe740441fa107f667978ae4c25`.
- GitHub Actions run `47790990900` completed successfully for the Supabase adapter change: frozen install, architecture and legacy boundary checks, public contract typecheck/tests, full workspace build, full typecheck, lint, and full test suite. The Supabase adapter test file passed all 5 tests; the complete suite reported 73 files and 457 tests passed.
- A Vercel sandbox could not be provisioned through the connected API in this session; no local checkout or sandbox is available for direct execution.
- The new boundary checker is incremental: current app shells still import legacy workspace packages directly. Those imports remain migration debt; this checker currently protects module/package direction and the new Clarity public facade entry points without making existing source fail immediately.
- The API transport, persistence and realtime adapters, complete app facades, and UI domain extraction are not complete. UI source/layout has not been changed.
- `agent-workspace` was not accessed or modified.

## Additional adapter work

- Added `AccessTokenAuthenticator` and a Supabase server adapter that verifies bearer tokens through Supabase's remote `auth.getUser(token)` endpoint.
- The adapter returns only the verified actor subject and stable retryability-aware errors; it does not construct tenant or permission context.
- `@neuron/auth` now has explicit `./client`, `./server`, and `./api` exports that point to actual build outputs. Core exposes the verifier only from its `./server` subpath.
- Adapter tests cover accepted subjects, missing and invalid tokens, upstream errors, and network failures.

## Remaining work

1. Implement HTTP/API, persistence, and event/realtime adapters behind core ports. Do not adapt legacy user-owned persistence into organization/project contracts until tenant and revision semantics are defined.
2. Complete strict application-shell boundary enforcement after adapters and application web/API facades replace existing direct workspace-package imports.
3. Begin web/API facade extraction and frontend domain migrations only after the adapter and boundary prerequisites are satisfied.
4. Continue domain extraction in isolated, tested vertical slices.

## Next safe action

Inspect the GitHub Actions run for the pushed commit; only close affected roadmap acceptance items when the recorded checks pass.
