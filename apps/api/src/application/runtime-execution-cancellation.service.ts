import type { WorkflowRuntimeResolver } from "@repo/application/api";

type ExecutionStatus = "pending" | "running" | "success" | "failed" | "timeout" | "cancelled";
interface CancellableExecution {
    id: string;
    workflowId: string;
    userId: string;
    status: ExecutionStatus;
    runtimeProviderId: string | null;
    runtimeInstanceId: string | null;
    runtimeExecutionId: string | null;
    result?: unknown;
    runtimeReconciliationLeaseToken?: string | null;
}
type CancelInput = { executionId: string; userId: string; reason?: string };
type CancelOutcome =
    | { ok: true; status: 200 | 202; body: Record<string, unknown> }
    | { ok: false; status: 404 | 409 | 502 | 503; code: string; message: string };

export async function cancelRuntimeExecution(
    input: CancelInput,
    dependencies: {
        getExecutionById: (userId: string, executionId: string) => Promise<CancellableExecution | null | undefined>;
        runtimeResolver: WorkflowRuntimeResolver;
        reconcileTerminalExecution?: (execution: CancellableExecution) => Promise<{
            status: ExecutionStatus; result: unknown; providerStatus: string;
        } | undefined>;
        updateExecutionStatus: (params: {
            executionId: string; userId: string; status: "cancelled";
            result: unknown; runtimeProviderStatus: string;
        }, workflowId: string) => Promise<unknown>;
    },
): Promise<CancelOutcome> {
    const execution = await dependencies.getExecutionById(input.userId, input.executionId);
    if (!execution) return { ok: false, status: 404, code: "EXECUTION_NOT_FOUND", message: "Execution not found." };
    if (execution.status === "cancelled") {
        return { ok: true, status: 200, body: { executionId: execution.id, status: "cancelled", idempotent: true } };
    }
    if (execution.status !== "pending" && execution.status !== "running") {
        return { ok: false, status: 409, code: "EXECUTION_NOT_ACTIVE", message: "Only active executions can be cancelled." };
    }
    const { runtimeProviderId, runtimeInstanceId, runtimeExecutionId } = execution;
    if (!runtimeProviderId || !runtimeInstanceId || !runtimeExecutionId) {
        return { ok: false, status: 409, code: "RUNTIME_EXECUTION_REFERENCE_INCOMPLETE", message: "The execution has no complete provider runtime identity." };
    }

    const resolved = dependencies.runtimeResolver.resolve(runtimeProviderId);
    if (!resolved.ok) {
        return { ok: false, status: 503, code: resolved.error.code, message: resolved.error.message };
    }
    const runtime = resolved.value;
    if (runtime.providerId !== runtimeProviderId || !runtime.capabilities.cancellation) {
        return { ok: false, status: 503, code: "RUNTIME_CANCELLATION_UNAVAILABLE", message: "The configured provider does not support cancellation for this execution." };
    }

    let cancelled;
    try {
        cancelled = await runtime.cancel(runtimeInstanceId, runtimeExecutionId, input.reason);
    } catch {
        return { ok: false, status: 502, code: "RUNTIME_CANCELLATION_FAILED", message: "The runtime provider could not process the cancellation request." };
    }
    if (!cancelled.ok) {
        return { ok: false, status: 502, code: cancelled.error.code, message: cancelled.error.message };
    }
    if (cancelled.value.id !== runtimeExecutionId || cancelled.value.instanceId !== runtimeInstanceId) {
        return { ok: false, status: 502, code: "RUNTIME_EXECUTION_IDENTITY_MISMATCH", message: "The runtime returned a different execution identity." };
    }
    if (cancelled.value.status !== "cancelled") {
        // A provider can complete while the cancellation request is in flight.
        // Reconcile provider-terminal outcomes immediately instead of waiting for
        // the next background poll; the database CAS remains the final authority.
        if (["succeeded", "failed", "timed_out"].includes(cancelled.value.status) && dependencies.reconcileTerminalExecution) {
            try {
                const reconciled = await dependencies.reconcileTerminalExecution(execution);
                if (reconciled && ["success", "failed", "timeout", "cancelled"].includes(reconciled.status)) {
                    return {
                        ok: true, status: 200,
                        body: { executionId: execution.id, runtimeExecutionId, status: reconciled.status,
                            runtimeStatus: reconciled.providerStatus, result: reconciled.result },
                    };
                }
            } catch {
                // The worker remains responsible for eventual reconciliation.
            }
        }
        return {
            ok: true, status: 202,
            body: { executionId: execution.id, runtimeExecutionId, status: execution.status, runtimeStatus: cancelled.value.status, accepted: true },
        };
    }

    try {
        await dependencies.updateExecutionStatus({
            executionId: execution.id,
            userId: input.userId,
            status: "cancelled",
            result: { provider: runtimeProviderId, runtimeExecutionId, providerStatus: cancelled.value.providerStatus },
            runtimeProviderStatus: cancelled.value.providerStatus,
        }, execution.workflowId);
    } catch {
        // A concurrent completion may have won the database's first-terminal-writer race.
        const latest = await dependencies.getExecutionById(input.userId, input.executionId);
        if (latest?.status === "cancelled") {
            return { ok: true, status: 200, body: { executionId: execution.id, status: "cancelled", idempotent: true } };
        }
        return { ok: false, status: 409, code: "EXECUTION_STATE_CHANGED", message: "The execution changed state while cancellation was being persisted." };
    }
    return {
        ok: true, status: 200,
        body: { executionId: execution.id, runtimeExecutionId, status: "cancelled", runtimeStatus: cancelled.value.status },
    };
}
