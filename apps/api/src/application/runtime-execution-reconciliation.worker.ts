import {
    createWorkerSupervisor,
    failure,
    success,
} from "@repo/application/api";
import type {
    Result,
    WorkerSupervisor,
    WorkerSupervisorOptions,
    WorkflowRuntimeResolver,
} from "@repo/application/api";
import { reconcileRuntimeExecution } from "./runtime-execution-reconciliation.service.js";

export interface RuntimeReconciliationClaim {
    readonly id: string;
    readonly workflowId: string;
    readonly userId: string;
    readonly status: "pending" | "running";
    readonly runtimeProviderId: string;
    readonly runtimeInstanceId: string;
    readonly runtimeExecutionId: string;
    readonly runtimeReconciliationLeaseToken: string;
    readonly runtimeReconciliationFailureCount: number;
}

export interface RuntimeExecutionReconciliationWorkerOptions {
    readonly claimBatch: (input: { batchSize: number; leaseMs: number }) => Promise<readonly RuntimeReconciliationClaim[]>;
    readonly releaseLease: (input: { executionId: string; leaseToken: string; retryAfterMs?: number; failureCountAction?: "increment" | "reset" }) => Promise<boolean>;
    readonly updateExecutionStatus: Parameters<typeof reconcileRuntimeExecution>[1]["updateExecutionStatus"];
    readonly runtimeResolver: WorkflowRuntimeResolver;
    readonly batchSize?: number;
    readonly leaseMs?: number;
    readonly concurrency?: number;
    readonly pollIntervalMs?: number;
    readonly retryInitialDelayMs?: number;
    readonly retryMaxDelayMs?: number;
}

export interface RuntimeExecutionReconciliationBatch {
    readonly claimed: number;
    readonly reconciled: number;
    readonly deferred: number;
    readonly rejected: number;
}

export function calculateRuntimeReconciliationRetryDelay(failureCount: number, initialDelayMs: number, maxDelayMs: number): number {
    if (!Number.isSafeInteger(failureCount) || failureCount < 0 ||
        !Number.isSafeInteger(initialDelayMs) || initialDelayMs < 1 ||
        !Number.isSafeInteger(maxDelayMs) || maxDelayMs < initialDelayMs) {
        throw new RangeError("Runtime reconciliation retry delay inputs are invalid.");
    }
    return Math.min(maxDelayMs, initialDelayMs * (2 ** Math.min(failureCount, 30)));
}

function validateOptions(options: RuntimeExecutionReconciliationWorkerOptions): {
    batchSize: number;
    leaseMs: number;
    concurrency: number;
    pollIntervalMs: number;
    retryInitialDelayMs: number;
    retryMaxDelayMs: number;
} {
    const batchSize = options.batchSize ?? 25;
    const leaseMs = options.leaseMs ?? 10 * 60_000;
    const concurrency = options.concurrency ?? 5;
    const pollIntervalMs = options.pollIntervalMs ?? 15_000;
    const retryInitialDelayMs = options.retryInitialDelayMs ?? 5_000;
    const retryMaxDelayMs = options.retryMaxDelayMs ?? 300_000;
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 250 ||
        !Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 30 * 60_000 ||
        !Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 25 ||
        !Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 1_000 || pollIntervalMs > 30 * 60_000 ||
        !Number.isSafeInteger(retryInitialDelayMs) || retryInitialDelayMs < 1_000 || retryInitialDelayMs > 30 * 60_000 ||
        !Number.isSafeInteger(retryMaxDelayMs) || retryMaxDelayMs < retryInitialDelayMs || retryMaxDelayMs > 30 * 60_000) {
        throw new RangeError("Runtime reconciliation worker configuration is invalid.");
    }
    return { batchSize, leaseMs, concurrency, pollIntervalMs, retryInitialDelayMs, retryMaxDelayMs };
}

/** Executes one durable, bounded reconciliation batch; exposed for deterministic integration tests. */
export async function runRuntimeExecutionReconciliationBatch(
    options: RuntimeExecutionReconciliationWorkerOptions,
): Promise<Result<RuntimeExecutionReconciliationBatch>> {
    const { batchSize, leaseMs, concurrency, pollIntervalMs, retryInitialDelayMs, retryMaxDelayMs } = validateOptions(options);
    let claims: readonly RuntimeReconciliationClaim[];
    try {
        claims = await options.claimBatch({ batchSize, leaseMs });
    } catch {
        return failure({
            code: "RUNTIME_RECONCILIATION_CLAIM_FAILED",
            message: "Could not claim provider executions for reconciliation.",
            retryable: true,
        });
    }

    let reconciled = 0;
    let deferred = 0;
    let rejected = 0;
    let retryableFailure = false;

    for (let offset = 0; offset < claims.length; offset += concurrency) {
        const group = claims.slice(offset, offset + concurrency);
        await Promise.all(group.map(async claim => {
            let retryAfterMs = 0;
            let failureCountAction: "increment" | "reset" | undefined;
            let leaseAlreadyInvalidated = false;
            try {
                const result = await reconcileRuntimeExecution(claim, {
                    runtimeResolver: options.runtimeResolver,
                    updateExecutionStatus: options.updateExecutionStatus,
                });
                if (result.ok) {
                    failureCountAction = "reset";
                    if (result.value.status === "pending" || result.value.status === "running") {
                        deferred += 1;
                        retryAfterMs = pollIntervalMs;
                    } else {
                        // Terminal persistence clears the lease atomically with the
                        // status transition. Do not issue a second release using the
                        // now-invalidated token.
                        reconciled += 1;
                        leaseAlreadyInvalidated = true;
                    }
                } else if (result.error.code === "RUNTIME_EXECUTION_STATE_CHANGED" || result.error.code === "RUNTIME_EXECUTION_LEASE_LOST") {
                    // A terminal transition cleared the lease, or a newer claimant replaced its token.
                    // Never release or reschedule a lease this worker no longer owns.
                    rejected += 1;
                    leaseAlreadyInvalidated = true;
                } else {
                    rejected += 1;
                    retryableFailure ||= result.error.retryable;
                    retryAfterMs = result.error.retryable
                        ? calculateRuntimeReconciliationRetryDelay(claim.runtimeReconciliationFailureCount, retryInitialDelayMs, retryMaxDelayMs)
                        : retryMaxDelayMs;
                    // Count every failed reconciliation, including permanent failures. The
                    // maximum delay throttles non-retryable failures; the counter keeps
                    // them visible to aggregate health diagnostics instead of hiding them.
                    failureCountAction = "increment";
                }
            } catch {
                rejected += 1;
                retryableFailure = true;
                retryAfterMs = calculateRuntimeReconciliationRetryDelay(claim.runtimeReconciliationFailureCount, retryInitialDelayMs, retryMaxDelayMs);
                failureCountAction = "increment";
            } finally {
                if (!leaseAlreadyInvalidated) {
                    try {
                        const released = await options.releaseLease({
                        executionId: claim.id,
                        leaseToken: claim.runtimeReconciliationLeaseToken,
                        ...(retryAfterMs > 0 ? { retryAfterMs } : {}),
                        ...(failureCountAction ? { failureCountAction } : {}),
                    });
                    // A false result means the lease fence rejected this update (for
                    // example, because ownership expired or changed). Do not report the
                    // batch as complete when durable scheduling was not confirmed.
                        if (!released) retryableFailure = true;
                    } catch {
                        retryableFailure = true;
                    }
                }
            }
        }));
    }

    if (retryableFailure) {
        return failure({
            code: "RUNTIME_RECONCILIATION_BATCH_INCOMPLETE",
            message: "One or more provider executions could not be reconciled or their lease update could not be confirmed.",
            retryable: true,
        });
    }
    return success({ claimed: claims.length, reconciled, deferred, rejected });
}

/** Repeats durable reconciliation batches under the shared backoff and shutdown supervisor. */
export function createRuntimeExecutionReconciliationWorker(
    options: RuntimeExecutionReconciliationWorkerOptions & { readonly supervisor: WorkerSupervisorOptions },
): WorkerSupervisor {
    validateOptions(options);
    return createWorkerSupervisor(() => runRuntimeExecutionReconciliationBatch(options), options.supervisor);
}
