import type { Result, WorkflowRuntimeResolver } from "@repo/application/api";
import { failure, success } from "@repo/application/api";

export interface RuntimeExecutionSnapshot {
    readonly id: string;
    readonly workflowId: string;
    readonly userId: string;
    readonly status: "pending" | "running" | "success" | "failed" | "timeout" | "cancelled";
    readonly runtimeProviderId: string | null;
    readonly runtimeInstanceId: string | null;
    readonly runtimeExecutionId: string | null;
    /** Present only for worker claims; fences persistence to the current lease owner. */
    readonly runtimeReconciliationLeaseToken?: string | null;
    readonly result?: unknown;
}

export interface ReconciledRuntimeExecution {
    readonly status: RuntimeExecutionSnapshot["status"];
    readonly result: unknown;
    readonly providerStatus: string;
    readonly completedAt?: string;
}

type TerminalExecutionStatus = Exclude<RuntimeExecutionSnapshot["status"], "pending" | "running">;

function terminalStatus(status: string): TerminalExecutionStatus | null {
    switch (status) {
        case "succeeded": return "success";
        case "failed": return "failed";
        case "cancelled": return "cancelled";
        case "timed_out": return "timeout";
        default: return null;
    }
}

/**
 * Pulls the provider's authoritative execution state into Clarity's durable
 * execution record. It never schedules retries or assumes provider recovery.
 */
export async function reconcileRuntimeExecution(
    execution: RuntimeExecutionSnapshot,
    dependencies: {
        readonly runtimeResolver: WorkflowRuntimeResolver;
        readonly updateExecutionStatus: (input: {
            executionId: string;
            userId: string;
            status: "success" | "failed" | "timeout" | "cancelled";
            result: unknown;
            finishedAt?: Date;
            runtimeProviderStatus: string;
            runtimeReconciliationLeaseToken?: string;
        }, workflowId: string) => Promise<{ result?: unknown; finishedAt?: Date | null }>;
    },
): Promise<Result<ReconciledRuntimeExecution>> {
    if (!execution.runtimeProviderId || !execution.runtimeInstanceId || !execution.runtimeExecutionId) {
        return failure({
            code: "RUNTIME_EXECUTION_REFERENCE_INCOMPLETE",
            message: "The execution does not contain a complete provider runtime identity.",
            retryable: false,
        });
    }

    if (execution.status !== "pending" && execution.status !== "running") {
        return success({
            status: execution.status,
            result: execution.result,
            providerStatus: execution.status,
        });
    }

    const resolved = dependencies.runtimeResolver.resolve(execution.runtimeProviderId);
    if (!resolved.ok) return resolved;
    const runtime = resolved.value;
    if (runtime.providerId !== execution.runtimeProviderId || !runtime.capabilities.executionInspection) {
        return failure({
            code: "RUNTIME_EXECUTION_INSPECTION_UNAVAILABLE",
            message: "The pinned provider cannot inspect this runtime execution.",
            retryable: false,
        });
    }

    let inspected;
    try {
        inspected = await runtime.inspect(execution.runtimeInstanceId, execution.runtimeExecutionId);
    } catch (error) {
        return failure({
            code: "RUNTIME_EXECUTION_INSPECTION_FAILED",
            message: error instanceof Error ? error.message : "The runtime execution inspection failed unexpectedly.",
            retryable: true,
        });
    }
    if (!inspected.ok) return inspected;
    if (inspected.value.id !== execution.runtimeExecutionId ||
        inspected.value.instanceId !== execution.runtimeInstanceId) {
        return failure({
            code: "RUNTIME_EXECUTION_IDENTITY_MISMATCH",
            message: "The runtime returned an execution belonging to a different runtime identity.",
            retryable: false,
        });
    }

    const status = terminalStatus(inspected.value.status);
    if (!status) {
        return success({
            status: execution.status,
            result: execution.result,
            providerStatus: inspected.value.providerStatus,
        });
    }

    let result: unknown = {
        provider: runtime.providerId,
        runtimeExecutionId: execution.runtimeExecutionId,
        providerStatus: inspected.value.providerStatus,
    };
    let completedAt = inspected.value.completedAt;
    if (runtime.capabilities.resultRetrieval) {
        let retrieved;
        try {
            retrieved = await runtime.retrieveResult(execution.runtimeInstanceId, execution.runtimeExecutionId);
        } catch (error) {
            return failure({
                code: "RUNTIME_RESULT_RETRIEVAL_FAILED",
                message: error instanceof Error ? error.message : "The runtime result retrieval failed unexpectedly.",
                retryable: true,
            });
        }
        if (!retrieved.ok) return retrieved;
        if (retrieved.value.executionId !== execution.runtimeExecutionId ||
            retrieved.value.instanceId !== execution.runtimeInstanceId) {
            return failure({
                code: "RUNTIME_RESULT_IDENTITY_MISMATCH",
                message: "The runtime returned a result belonging to a different execution.",
                retryable: false,
            });
        }
        if (retrieved.value.status !== inspected.value.status) {
            return failure({
                code: "RUNTIME_RESULT_STATUS_MISMATCH",
                message: "The runtime result status does not match the inspected terminal execution status.",
                retryable: false,
            });
        }
        // Null is a valid provider output. Fall back to the error envelope only
        // when the output property is absent, not when it is explicitly null.
        result = Object.prototype.hasOwnProperty.call(retrieved.value, "output")
            ? retrieved.value.output
            : retrieved.value.error ?? result;
        completedAt = retrieved.value.completedAt ?? completedAt;
    }

    let persisted;
    try {
        persisted = await dependencies.updateExecutionStatus({
            executionId: execution.id,
            userId: execution.userId,
            status,
            result,
            runtimeProviderStatus: inspected.value.providerStatus,
            ...(execution.runtimeReconciliationLeaseToken ? { runtimeReconciliationLeaseToken: execution.runtimeReconciliationLeaseToken } : {}),
            ...(completedAt && Number.isFinite(Date.parse(completedAt)) ? { finishedAt: new Date(completedAt) } : {}),
        }, execution.workflowId);
    } catch (error) {
        const errorCode = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
        const stateConflict = errorCode === "EXECUTION_STATE_CONFLICT";
        const leaseConflict = errorCode === "EXECUTION_LEASE_CONFLICT";
        return failure({
            code: stateConflict ? "RUNTIME_EXECUTION_STATE_CHANGED" : leaseConflict ? "RUNTIME_EXECUTION_LEASE_LOST" : "RUNTIME_EXECUTION_PERSISTENCE_FAILED",
            message: error instanceof Error ? error.message : "Could not persist the provider's terminal execution outcome.",
            retryable: !stateConflict && !leaseConflict,
        });
    }

    const persistedResult = Object.prototype.hasOwnProperty.call(persisted, "result")
        ? persisted.result
        : result;
    const persistedCompletedAt = persisted.finishedAt instanceof Date && Number.isFinite(persisted.finishedAt.getTime())
        ? persisted.finishedAt.toISOString()
        : completedAt && Number.isFinite(Date.parse(completedAt))
            ? new Date(completedAt).toISOString()
            : undefined;

    return success({
        status,
        result: persistedResult,
        providerStatus: inspected.value.providerStatus,
        ...(persistedCompletedAt ? { completedAt: persistedCompletedAt } : {}),
    });
}
