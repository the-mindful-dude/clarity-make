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
}

export interface RuntimeExecutionReconciliationWorkerOptions {
    readonly claimBatch: (input: { batchSize: number; leaseMs: number }) => Promise<readonly RuntimeReconciliationClaim[]>;
    readonly releaseLease: (input: { executionId: string; leaseToken: string }) => Promise<boolean>;
    readonly updateExecutionStatus: Parameters<typeof reconcileRuntimeExecution>[1]["updateExecutionStatus"];
    readonly runtimeResolver: WorkflowRuntimeResolver;
    readonly batchSize?: number;
    readonly leaseMs?: number;
    readonly concurrency?: number;
    readonly supervisor: WorkerSupervisorOptions;
}

export interface RuntimeExecutionReconciliationBatch {
    readonly claimed: number;
    readonly reconciled: number;
    readonly deferred: number;
    readonly rejected: number;
}

/**
 * Reconciles provider-owned executions from a durable, fenced database queue.
 * Provider errors never cause Clarity to invent an outcome or retry execution.
 */
export function createRuntimeExecutionReconciliationWorker(
    options: RuntimeExecutionReconciliationWorkerOptions,
): WorkerSupervisor {
    const batchSize = options.batchSize ?? 25;
    const leaseMs = options.leaseMs ?? 10 * 60_000;
    const concurrency = options.concurrency ?? 5;
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 250 ||
        !Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 30 * 60_000 ||
        !Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 25) {
        throw new RangeError("Runtime reconciliation worker configuration is invalid.");
    }

    const runBatch = async (): Promise<Result<RuntimeExecutionReconciliationBatch>> => {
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
                try {
                    const result = await reconcileRuntimeExecution(claim, {
                        runtimeResolver: options.runtimeResolver,
                        updateExecutionStatus: options.updateExecutionStatus,
                    });
                    if (result.ok) {
                        if (result.value.status === "pending" || result.value.status === "running") deferred += 1;
                        else reconciled += 1;
                    } else {
                        rejected += 1;
                        retryableFailure ||= result.error.retryable;
                    }
                } catch {
                    rejected += 1;
                    retryableFailure = true;
                } finally {
                    try {
                        const released = await options.releaseLease({
                            executionId: claim.id,
                            leaseToken: claim.runtimeReconciliationLeaseToken,
                        });
                        if (!released) {
                            // A missing lease is expected if a terminal status update cleared it.
                            // The row may also have been reclaimed; never release another worker's lease.
                        }
                    } catch {
                        retryableFailure = true;
                    }
                }
            }));
        }

        if (retryableFailure) {
            return failure({
                code: "RUNTIME_RECONCILIATION_BATCH_INCOMPLETE",
                message: "One or more provider executions could not be reconciled; their leases will expire or be reclaimed.",
                retryable: true,
            });
        }
        return success({ claimed: claims.length, reconciled, deferred, rejected });
    };

    return createWorkerSupervisor(runBatch, options.supervisor);
}
