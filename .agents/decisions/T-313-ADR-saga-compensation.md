# ADR T-313: Opt-in Saga Compensation

- Status: Accepted for implementation
- Date: 2026-12-01
- Decision authority: explicit user approval in the Clarity Make refactor conversation
- Scope: RT-05.2

## Context

The runtime contract promises compensating actions, but the prior graph contract only defined error-edge routing and `fallbackNodeId`. Those mechanisms redirect control flow; they do not reverse completed side effects. The runtime needs an explicit, bounded compensation contract without changing existing workflows.

## Decision

Add optional `executionConfig.compensationNodeId` to the shared node configuration and versioned v1 graph-node configuration.

A node with this property registers its compensation handler only after its own execution succeeds. If the workflow reaches a fatal node failure (`continueOnError` is not true), or execution is cancelled/aborted, the runtime executes registered compensation handlers in reverse successful-completion order.

Each compensation handler is an ordinary graph node referenced by ID, but it is excluded from normal root/edge traversal and invoked only by the compensation runner. The handler receives a typed `compensationContext` property on `NodeExecutorContext`:

- `originalNodeId`: the node whose successful side effect is being reversed
- `originalOutput`: the original node's successful output
- `failure`: the fatal error summary, or null when the workflow was aborted without an Error cause

The handler's own node execution policy, including its timeout and retry policy, applies. Every executor attempt receives an attempt-scoped `AbortSignal` linked to the workflow signal. On timeout or parent cancellation, the runtime aborts that signal and waits for the executor promise to settle before returning the timeout/cancellation outcome; this prevents retries or saga compensation from overlapping an unsettled attempt. Compensation runs sequentially, in reverse completion order. A failed compensation is logged and emitted as a node failure, but does not prevent earlier compensations from running and does not replace the original workflow failure/cancellation.

Existing error-edge and `fallbackNodeId` behavior remains unchanged. A compensation target must exist in the graph, cannot refer to its declaring node, and cannot itself declare a nested compensation action.

## Consequences and constraints

- The new field is optional, so existing v1 payloads remain valid.
- Compensation is opt-in; no behavior is inferred for nodes without an explicit handler.
- The runtime executes compensation at most once per in-memory Runtime execution instance.
- The compensation stack is process-local and not durable. A process crash can interrupt compensation; restart recovery, durable saga state, and idempotency keys are not part of this tranche.
- Timeout and cancellation are cooperative. JavaScript cannot forcibly terminate a non-cooperative executor; if it ignores its signal and never settles, the workflow remains pending and compensation does not begin. This is an intentional safety trade-off: the runtime does not claim an in-flight side effect has stopped when it cannot prove settlement. Executors must observe `AbortSignal` and clean up before settling.
- Compensation is best-effort. Failed handlers are logged and later handlers still run. Operators must inspect node execution events/logs to identify incomplete rollback.
- Compensation is not a database transaction and cannot guarantee restoration of external systems.
- The existing domain event vocabulary is retained; compensation invocations appear as normal node started/succeeded/failed events for the handler node ID.

## Validation

Required tests cover reverse completion order, original output context, failure isolation, abort-triggered compensation, reference validation, and backward-compatible parsing of v1 graph configuration. Required repository validation remains `pnpm test`, `pnpm check-types`, and `pnpm lint`.
