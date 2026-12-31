# Xiron runtime integration reference

## Upstream project

- Repository: [xiron-runtime/xiron](https://github.com/xiron-runtime/xiron)
- Canonical source URL: https://github.com/xiron-runtime/xiron.git
- License and contribution terms: verify directly in the upstream repository before copying or redistributing implementation material.
- Integration posture: Xiron is Clarity's initial runtime provider, not a dependency of Clarity's domain model. Clarity must remain able to replace it with another provider implementing `WorkflowRuntimePort`.

## Source revision inspected

The initial adapter contract review inspected upstream `dev` at commit
[`32c97e94120112a9934e03c189d77ddd218b7cbd`](https://github.com/xiron-runtime/xiron/commit/32c97e94120112a9934e03c189d77ddd218b7cbd).

This is a source-review reference, not a production compatibility pin. Before deployment or an adapter upgrade, select an immutable upstream commit/tag, record it in deployment configuration, and rerun the adapter and integration test suites against that exact revision. Do not rely on the moving `dev` branch as a production contract.

## Ownership boundary

Clarity owns project and organization identity, authorization, Assembly authoring/versioning, deployment policy, provider selection, and the mapping between Clarity resources and provider resources.

The selected runtime provider owns execution scheduling, durability, retries, recovery, cancellation mechanics, and runtime-side execution state. Clarity must not build a second durable scheduler, lease manager, or recovery engine to compensate for a provider feature gap.

The provider-neutral contract is `modules/core/src/ports/workflow-runtime.ts`; the application launch coordinator is `modules/core/src/runtime/workflow-runtime-application.ts`; provider selection is handled by `modules/core/src/runtime/workflow-runtime-resolver.ts`; and the Xiron HTTP anti-corruption adapter is `modules/core/src/adapters/runtimes/xiron-http.ts`. Xiron request/response DTOs and protocol details must remain private to that adapter. Application/domain code must depend only on `WorkflowRuntimePort` and normalized Clarity-owned types.

## Current adapter coverage and explicit gaps

The adapter currently maps artifact registration, instance provisioning, execution start/inspection, result retrieval, cancellation, and signal publication. It validates the Xiron Assembly artifact format and preserves unknown provider execution states as `unknown` while retaining the raw provider status for diagnostics.

The adapter does **not** implement event streaming. Its `eventStreaming` capability must remain `false` until a provider-neutral event contract and a tested Xiron transport implementation exist. Do not infer streaming support from the upstream repository's existence of event-related APIs.

## Production acceptance gates

Before the Xiron adapter is used for production execution, verify against the exact pinned revision:

1. Authentication, authorization, and tenant isolation for artifact registration/lookup, instances, executions, events, results, signals, and administrative endpoints.
2. Idempotent registration and execution-start semantics under retries and ambiguous network failures.
3. Concurrent execution behavior, provider limits, backpressure, and timeout/cancellation races.
4. Restart persistence and recovery using the selected durable storage backend.
5. Backup/restore and data-retention behavior for runtime state.
6. Execution result and event consistency, including reconnect/replay behavior if event streaming is implemented.
7. End-to-end compatibility for every operation advertised by `RuntimeProviderCapabilities`.

The architecture must keep the control plane and provider selection replaceable. If Xiron cannot meet an acceptance gate, Clarity may select another provider through the same port; it must not silently route an in-flight execution to a different provider.

## Change procedure

For each upstream compatibility update:

- Record the new immutable upstream revision and the date reviewed.
- Review upstream API/DTO/route changes and update only the Xiron adapter.
- Add or update adapter contract tests for changed behavior.
- Run the full repository CI and provider-backed integration tests against the pinned revision.
- Update this document's revision and coverage notes only after the evidence is available.


## Clarity Assembly artifact compatibility

Clarity's canonical immutable artifact is compiled as `clarity-assembly-v1` by `modules/core/src/assemblies/assembly-artifact.ts`. It includes a schema version, workflow identity, revision, normalized graph, and SHA-256 digest. The compiler provides structural validation and deterministic serialization; it does not replace node-type-specific semantic validation or provider compilation.

The current Xiron HTTP adapter accepts `xiron-assembly` and rejects other formats. Therefore `clarity-assembly-v1` must not be sent directly to Xiron or relabeled as `xiron-assembly`. Add a dedicated, versioned Clarity-to-Xiron compiler only after the upstream Assembly contract and supported node semantics are verified against a pinned Xiron revision. Preserve both the canonical Clarity digest and the provider-compiled artifact digest in deployment metadata.


## Persisted canonical artifacts

Canonical Assembly compilation is now anchored to a persisted `workflow_versions` row. The API application service first loads the requested version through an owner-scoped repository query, compiles only that stored snapshot, and stores the `clarity-assembly-v1` payload, SHA-256 digest, and format on the same version record. Artifact metadata is an all-or-none database bundle. Persistence is write-once: identical retries return the existing artifact, while a different digest cannot replace it. This prevents a mutable editor graph or a later workflow edit from silently changing the source artifact associated with a version.

Provider-compiled artifacts and remote provider references must remain separate from this canonical record. A provider adapter may transform the canonical artifact, but it must retain the canonical digest as source provenance and record its own compiled digest/reference independently. The current Xiron adapter accepts `xiron-assembly`, so this persisted Clarity artifact is not yet eligible for direct Xiron registration.


## Provider-scoped artifact registry

Provider registration results are stored in `workflow_runtime_artifacts`, not in the canonical `workflow_versions.artifact_*` columns. Each mapping is unique for a workflow version, provider ID, and canonical Clarity digest. It records the provider's artifact format, remote artifact ID and revision, optional provider-computed digest, and adapter metadata. The source canonical digest remains a separate required field, so a provider-side recompile or re-registration cannot overwrite Clarity's artifact identity.

The repository only accepts a mapping when the caller owns the workflow and the selected version already has the exact canonical digest. Repeated identical registration records are idempotent; a different remote artifact identity for the same provider/source tuple is rejected. This is intentionally a registration persistence boundary, not a provider compiler: the current Xiron adapter still rejects `clarity-assembly-v1` and accepts `xiron-assembly` only. A verified Clarity-to-Xiron compiler is still required before Xiron registration can be enabled. Deployment records have not yet been switched to provider mappings; that remains a separate rollout step after provider compilation and compatibility tests.


## Provider-specific Assembly compiler boundary

Clarity's canonical artifact and a provider's executable artifact are different contracts. The new `WorkflowArtifactCompilerPort` and explicit compiler resolver isolate that translation by provider ID. The compilation application requires a canonical `clarity-assembly-v1` artifact with a valid SHA-256 digest, verifies the returned provider target format, and rejects any compiler that changes the workflow identity or immutable revision. It returns the canonical source digest independently from the provider artifact and digest.

This layer is intentionally non-durable and side-effect limited: it does not register artifacts, persist mappings, launch executions, retry, or schedule. Those operations remain separate application boundaries. No Xiron compiler is registered yet. A Clarity-to-Xiron translation must wait until the upstream Assembly contract and supported node semantics are verified against a pinned Xiron revision; the new port permits another provider to be added without changing Clarity's canonical artifact or runtime contracts.

The previous CI run identified a module-boundary violation: API services imported core internals directly. Those services now import the compiler/runtime artifact contracts through `@repo/application/api`, keeping the API facade as the permitted integration seam.


## Concrete Xiron v1 Assembly compiler

The Xiron adapter now includes a compiler for the upstream `xiron/v1` Assembly manifest. Its structure follows the pinned SDK contract: `apiVersion`, `kind`, `capabilities`, `bindings`, and optional public params/result declarations. The compiler does not equate Clarity's editor graph with Xiron's manifest.

Clarity node behavior is injected through `XironNodeCompiler` implementations keyed by node type. Each translator must explicitly declare its Xiron executor, params, results, and optional capability config. Edge behavior is injected through `XironEdgeCompiler`, which must explicitly produce Xiron structured value mappings and validations. This preserves the Xiron contract's distinction between capability invocation and dependency/value bindings. Missing node translators and translator errors fail closed.

The compiler validates the immutable Clarity artifact identity/revision/digest and graph references, emits deterministic provider artifact content and a SHA-256 digest, and observes cancellation. It is deliberately not auto-configured with speculative translators. Clarity must implement and test concrete translators for each supported node type before routing production workflows through this compiler.

**Upstream contract reference:** `xiron-runtime/xiron`, revision `68a30a4db6712e34f1d30af386914efff1472ed7`, particularly `packages/assembly-sdks/typescript/src/manifest.ts`, `packages/assembly-sdks/typescript/src/assembly.ts`, and `examples/durable_execution_ts/assembly.ts`.


## Workflow version registration orchestration

The API application now composes the existing immutable canonical artifact persistence, provider compiler resolver, runtime provider resolver, remote artifact registration, and owner-authorized provider mapping persistence into one operation. Provider selection is explicit. Compiler and runtime provider IDs must agree; the runtime must advertise artifact-registration support; and the returned provider reference must identify that same provider before Clarity persists it.

Compilation and runtime failures short-circuit before the mapping write. The canonical Clarity digest is retained independently from the provider-compiled artifact digest and the provider's registration digest. The service does not start executions or implement scheduling, retry, or recovery; those remain the selected runtime's responsibility.

A remote registration may succeed before the subsequent Clarity database mapping write fails. The remote artifact can then be orphaned from Clarity's perspective. The provider registration operation should be idempotent; automated compensation must wait until provider artifact deletion semantics are part of the runtime contract.


## Compiler integrity and port-level binding validation

Before any provider translation, the Xiron compiler now recomputes the canonical SHA-256 digest using the same canonical payload shape as Clarity's Assembly compiler: `{ content, configuration }`. This prevents a caller from supplying valid-looking digest syntax while changing executable graph content. Structural graph errors are checked first so dangling/duplicate references remain distinguishable from digest mismatch.

Translator output is validated against Xiron's pinned manifest contract. Capability input and result ports must be valid and uniquely named. Each binding target must exist on the destination capability's declared params; a capability-result source must exist on the source capability's declared results. Structured value references are restricted to the documented discriminated kinds. Recursive arrays and objects are validated as value-reference trees.

Canonical source and translated provider content are rejected if they contain cycles, non-finite numbers, non-plain objects, unsafe keys, or non-JSON values. These checks occur before remote registration, so invalid translations cannot create provider artifacts.


## Deployment pinning to immutable runtime artifacts

Migration `0024_deployment_workflow_version_pinning` adds nullable `workflow_version_id` and `runtime_artifact_id` references to deployments. The database enforces that the references are set together and restricts deletion while a deployment still pins either record. Existing deployments remain unpinned and continue using the existing execution path.

The deployment API accepts `workflowVersionNumber` and `runtimeProviderId` as a pair. The repository resolves the version within the authenticated workflow, requires its persisted `clarity-assembly-v1` canonical artifact, compares the submitted executable graph against the canonical artifact graph (ignoring editor-only position/metadata and normalizing object-key order), then resolves a provider mapping whose canonical digest exactly matches the version. Only after all checks does it persist both foreign keys.

The deployed-execution read model carries the two reference IDs, but this change does not yet invoke the provider runtime. Existing deployments and requests without an explicit version/provider pair remain on the legacy graph executor. The next integration step must load the full provider artifact reference and add an explicit, rollout-gated runtime launch path with status/result projection; it must not fall back silently between providers.


Deployment pin validation failures are returned as HTTP 409 Conflict (rather than an internal-server error): the requested version may not yet have a canonical artifact, the selected provider may not have a registration mapping, or the submitted graph may not match the immutable version. The deployment is not created in any of these cases.


## Provider-backed deployed execution lifecycle

Migration `0025_execution_runtime_identity` adds `runtime_provider_id`, `runtime_instance_id`, `runtime_execution_id`, and `runtime_provider_status` to Clarity executions. A database check requires the provider, instance, and execution IDs to be either all absent or all non-empty, and a unique composite index protects the provider execution identity. The deployment execution query loads the pinned provider artifact mapping and converts its stored fields into the provider-neutral `RuntimeArtifactReference`; ordinary deployment metadata projections continue to omit those fields.

For a deployment pinned to an immutable workflow version and runtime artifact, Clarity now provisions that already-registered artifact through the explicitly resolved provider and starts a detached execution. It does not recompile or re-register on the request path. The Clarity execution UUID is passed as both the runtime idempotency key and correlation ID. The runtime execution identity is persisted with an atomic first-writer-wins condition: an active Clarity execution can receive its provider identity once, and only an identical identity may be replayed idempotently. This prevents competing launches from silently replacing the external execution associated with a Clarity execution. The identity is persisted before the Clarity execution transitions to `running`. If identity persistence fails after the provider has accepted work, Clarity attempts provider cancellation. It records a failed terminal outcome only after the provider confirms cancellation of the exact execution; rejected, ambiguous, mismatched, or non-terminal cancellation responses leave the local execution non-terminal and return a cleanup-required response. If identity persistence succeeded but running-state persistence fails, the same confirmation rule applies; otherwise the existing reconciliation worker retains the durable provider identity. If the provider is unavailable or missing required capabilities, the pinned deployment fails closed; it never silently invokes the legacy graph executor. Unpinned legacy deployments retain their existing behavior.

The API runtime configuration currently enables Xiron only when `WORKFLOW_RUNTIME_PROVIDER_ID=xiron`, `XIRON_RUNTIME_BASE_URL`, and `XIRON_RUNTIME_TOKEN` are all present. The provider registry is explicit and replaceable; adding another runtime requires a separate adapter and configuration entry, not changes to deployment application logic.

Authenticated execution reads reconcile a stored provider execution identity by inspecting the provider. The service verifies the returned execution and instance IDs, retrieves terminal results when supported, and persists the provider's terminal state through Clarity's existing atomic first-terminal-writer-wins transition. Authenticated reads retain a bounded opportunistic reconciliation path. In addition, migration `0026_runtime_execution_reconciliation_leases` adds durable lease token/expiry columns, a due-work partial index, and a database check requiring lease token and expiry to be populated together. The API process starts a bounded reconciliation worker only when a runtime provider is explicitly configured. The worker claims rows in a short PostgreSQL transaction using `FOR UPDATE SKIP LOCKED`, performs provider calls outside the transaction in bounded parallel groups, and releases leases with token fencing. Expired leases are reclaimable after process termination; terminal status writes clear leases atomically. Worker shutdown is joined before the API disposes its database pool. Batch size, concurrency, lease duration, polling interval, and retry backoff are configurable. This worker reconciles outcomes only; it does not retry or restart provider executions. The current Xiron adapter reports `eventStreaming: false`, so no event-streaming support is assumed.

Before production rollout, validate against a non-production Xiron deployment, then add authenticated cancellation/retry controls and reconciliation backlog alerting. The provider remains responsible for durable scheduling, execution recovery, and retry semantics.


## Bounded provider HTTP requests

The Xiron HTTP adapter applies a 30-second request deadline by default. Deployments may override it with `requestTimeoutMs` when constructing the adapter; accepted values are integers from 1,000 through 120,000 milliseconds. The deadline covers both response-header acquisition and response-body consumption, so a provider that sends headers but stalls its body is still bounded.

Caller cancellation is composed with the adapter-owned deadline. Caller aborts return `RUNTIME_REQUEST_ABORTED`; deadline expiry returns `RUNTIME_REQUEST_TIMEOUT`; other network failures remain `RUNTIME_TRANSPORT_UNAVAILABLE`. All three are retryable transport outcomes. The adapter clears its timer and caller abort listener on every completion path. This bounds provider I/O without moving scheduling, retry, or durability responsibilities into Clarity.

## Verified Xiron execution-start idempotency gap

The adapter sends attempt_id and logical_operation_id in the detached-start request. However, the upstream Xiron source reviewed at commit 68a30a4db6712e34f1d30af386914efff1472ed7 declares these fields in protocol.ExecuteRequest but the HTTP Handler.Execute path calls i.Execute(ctx, input) without forwarding either field. Instance.Execute then creates a new execution and generates its own correlation, logical-operation, and attempt identities. Therefore the presence of these JSON fields does not establish replay-safe start semantics at this revision.

Clarity's runtime capability contract now includes optional idempotentExecutionStart. The deployed execution service requires an explicit true before provisioning or starting a pinned execution. The Xiron adapter does not advertise this capability, so pinned Xiron launches fail closed with HTTP 503 rather than risk duplicate external executions after a lost response. Do not enable this capability until the upstream handler persists and honors caller-supplied identity and an integration test proves repeated requests return the same execution.

Upstream evidence: [Xiron instance_executions.go](https://github.com/xiron-runtime/xiron/blob/68a30a4db6712e34f1d30af386914efff1472ed7/runtime/internal/api/handlers/instances/instance_executions.go), [protocol instance.go](https://github.com/xiron-runtime/xiron/blob/68a30a4db6712e34f1d30af386914efff1472ed7/shared/types/protocol/instance.go), and [instance Execute](https://github.com/xiron-runtime/xiron/blob/68a30a4db6712e34f1d30af386914efff1472ed7/runtime/internal/instance/instance.go).

## Follow-up review of Xiron execution identity — 2026-12-29

A review of upstream Xiron at [`89304c4005d024bef78aa6ce3ea797f7ca4b007f`](https://github.com/xiron-runtime/xiron/commit/89304c4005d024bef78aa6ce3ea797f7ca4b007f) confirms that the executor protocol distinguishes two identities: `attempt_id` is per invocation, while `logical_operation_id` is stable across retries and restarts. The HTTP `ExecuteRequest` DTO declares both fields in `shared/types/protocol/instance.go`, but `runtime/internal/api/handlers/instances/instance_executions.go` currently passes only `body.Params` to `Instance.Execute`. The API therefore does not propagate either caller-supplied identity into the execution.

Clarity's Xiron adapter now maps its stable `idempotencyKey` to `logical_operation_id`; it no longer mislabels that stable key as `attempt_id`, and it does not misuse `correlationId` as a logical operation identity. The current Xiron HTTP request DTO has no `correlation_id` field. This is a semantic correction to request translation, **not** evidence that Xiron supports replay-safe HTTP startup. `idempotentExecutionStart` remains `false`, and pinned Xiron deployments remain blocked until the HTTP handler and execution persistence path honor stable logical-operation identity and prove duplicate-start replay behavior with integration tests.

## Provider cancellation confirmation semantics

A successful cancellation API response is not by itself proof that external work stopped. Clarity accepts compensation only when the provider response identifies the exact requested instance and execution and reports the terminal `cancelled` status. An accepted-but-running response, a mismatched identity, a rejected Result, or a thrown transport error is treated as unresolved cleanup. In that case Clarity does not write a failed terminal state based on an unconfirmed stop; it returns the provider identities for recovery. The startup/cancellation race follows the same rule and returns `Runtime Cleanup Required` rather than reporting cleanup as complete.


## Durable cleanup of cancelled provider executions

Migration `0028_runtime_cleanup_recovery` adds `executions.runtime_cleanup_required`. A local transition to `cancelled` sets this flag when provider execution identity is already attached; identity attachment to an execution cancelled during provider startup sets it in the same database update. The cleanup obligation therefore survives API process termination.

The existing reconciliation claimant now includes terminal cancelled rows carrying this flag, using the same `FOR UPDATE SKIP LOCKED` claim transaction, lease fencing, bounded concurrency, and retry counter as active execution reconciliation. For cleanup claims, the worker verifies the exact provider identity, inspects provider state when supported, and requests cancellation only while work remains active. Cleanup intent is cleared only after the provider reports the exact execution and instance in a terminal state. An accepted-but-running cancellation remains queued with backoff. This recovers cleanup for identities persisted by Clarity; it does not solve the separate case where the database is unavailable before provider identity can be stored.


## Cleanup recovery index scope

Migration `0028_runtime_cleanup_recovery` uses a dedicated partial index for cancelled executions whose provider cleanup intent is still set. Active pending/running executions remain covered by the existing `executions_runtime_reconciliation_due_idx` from migration `0026`; the cleanup index therefore avoids duplicating active rows and keeps its key space limited to the terminal recovery queue. The predicate also requires a persisted runtime execution identity, matching the worker's claim eligibility.


The cleanup partial index intentionally does not reference the `execution_status` enum. The `runtime_cleanup_required` flag is only set for cancellation cleanup, so the flag plus non-null provider execution identity is sufficient to target recovery rows. Avoiding an enum literal also keeps migration `0028` safe when PostgreSQL has not yet committed the newly introduced `cancelled` enum value from an earlier migration in the same migration batch.


Terminal reconciliation writes and their conflict classification also use PostgreSQL `clock_timestamp()`; the API host clock is not used to decide whether a matching lease expired. Lease release is fenced by both the claim token and an unexpired `runtime_reconciliation_lease_until` deadline. Token equality alone is insufficient because an expired worker can finish provider I/O before another worker replaces its token; checking the deadline prevents that stale worker from releasing or completing cleanup after its lease window. Claim eligibility, lease expiry assignment, retry scheduling, and release fencing use PostgreSQL `clock_timestamp()` by default rather than API-host wall clocks. This keeps ownership decisions consistent when API replicas have clock skew; deterministic repository tests may still inject an explicit claim timestamp.


## Cancellation acknowledgement remains a retryable cleanup state

A provider cancellation response that still reports `pending` or `running` does not complete cleanup. The worker retains `runtime_cleanup_required` and schedules another inspection/cancellation attempt using the existing bounded exponential backoff. It does not treat the provider acknowledgement as terminal, and it does not create a separate retry queue. The maximum-delay path remains reserved for non-retryable identity, capability, or provider-contract failures.


## Lease renewal for long-running reconciliation

The reconciliation worker renews each claim at one-third of the configured lease duration while provider inspection, result retrieval, or cleanup is in progress. Renewal preserves the original fencing token and retry metadata and uses PostgreSQL `clock_timestamp()`; it succeeds only for the matching, unexpired lease on an active execution or a cancelled execution with outstanding cleanup intent. A rejected or failed heartbeat stops the worker from releasing or rescheduling a non-terminal claim. Terminal compare-and-set writes remain independently fenced by the token and database expiry predicate. Renewal does not add a scheduler or alter provider-owned retry semantics.

## Retention while provider cleanup is outstanding

Single-execution deletion is rejected with HTTP 409 while the durable `runtime_cleanup_required` flag is set. Workflow-wide terminal-history deletion excludes those rows and reports their count as `cleanupPendingCount`. This preserves provider identity and cleanup intent until the existing reconciliation worker confirms a terminal provider state and clears the flag. The deletion predicate checks the flag in the database write itself, so a caller cannot bypass the guard with a stale read.
