import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/application/api";
import type { WorkflowRuntimePort, WorkflowRuntimeResolver } from "@repo/application/api";
import {
    runRuntimeExecutionReconciliationBatch,
    type RuntimeReconciliationClaim,
    calculateRuntimeReconciliationRetryDelay,
} from "../src/application/runtime-execution-reconciliation.worker.js";

function fixture(overrides: Partial<WorkflowRuntimePort> = {}) {
    const runtime: WorkflowRuntimePort = {
        providerId: "xiron",
        capabilities: {
            artifactRegistration: true,
            instanceProvisioning: true,
            detachedExecution: true,
            executionInspection: true,
            resultRetrieval: true,
            cancellation: true,
            signals: true,
            eventStreaming: false,
        },
        registerArtifact: vi.fn(),
        provision: vi.fn(),
        start: vi.fn(),
        inspect: vi.fn(async (_instanceId: string, executionId: string) => success({
            id: executionId,
            instanceId: "instance-1",
            status: executionId === "runtime-success" ? "succeeded" as const : "waiting" as const,
            providerStatus: executionId === "runtime-success" ? "succeeded" : "waiting",
        })),
        retrieveResult: vi.fn(async (_instanceId, executionId) => success({
            executionId,
            instanceId: "instance-1",
            status: "succeeded" as const,
            output: { value: 42 },
        })),
        cancel: vi.fn(),
        publishSignal: vi.fn(),
        ...overrides,
    };
    const runtimeResolver: WorkflowRuntimeResolver = {
        resolve: vi.fn(() => success(runtime)),
        list: () => ["xiron"],
    };
    const claims: RuntimeReconciliationClaim[] = [
        {
            id: "execution-success",
            workflowId: "workflow-1",
            userId: "user-1",
            status: "running",
            cleanupRequired: false,
            runtimeProviderId: "xiron",
            runtimeInstanceId: "instance-1",
            runtimeExecutionId: "runtime-success",
            runtimeReconciliationLeaseToken: "lease-1",
            runtimeReconciliationFailureCount: 0,
        },
        {
            id: "execution-waiting",
            workflowId: "workflow-1",
            userId: "user-1",
            status: "running",
            cleanupRequired: false,
            runtimeProviderId: "xiron",
            runtimeInstanceId: "instance-1",
            runtimeExecutionId: "runtime-waiting",
            runtimeReconciliationLeaseToken: "lease-2",
            runtimeReconciliationFailureCount: 0,
        },
    ];
    return {
        runtime,
        runtimeResolver,
        claims,
        claimBatch: vi.fn(async () => claims),
        releaseLease: vi.fn(async () => true),
        updateExecutionStatus: vi.fn(async () => ({ result: { value: 42 }, finishedAt: new Date("2026-12-27T18:00:00.000Z") })),
    };
}

describe("durable runtime execution reconciliation worker", () => {
    it("reconciles terminal outcomes and releases every fenced lease in a bounded batch", async () => {
        const f = fixture();
        const result = await runRuntimeExecutionReconciliationBatch({
            claimBatch: f.claimBatch,
            releaseLease: f.releaseLease,
            updateExecutionStatus: f.updateExecutionStatus,
            runtimeResolver: f.runtimeResolver,
            batchSize: 10,
            leaseMs: 60_000,
            concurrency: 2,
        });

        expect(f.claimBatch).toHaveBeenCalledWith({ batchSize: 10, leaseMs: 60_000 });
        expect(f.updateExecutionStatus).toHaveBeenCalledOnce();
        expect(f.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-success",
            status: "success",
            runtimeProviderStatus: "succeeded",
        }), "workflow-1");
        // The successful terminal write clears its lease in the same DB update.
        // Only the still-running execution requires a scheduled lease release.
        expect(f.releaseLease).toHaveBeenCalledTimes(1);
        expect(f.releaseLease).toHaveBeenCalledWith({ executionId: "execution-waiting", leaseToken: "lease-2", retryAfterMs: 15_000, failureCountAction: "reset" });
        expect(result).toMatchObject({
            ok: true,
            value: { claimed: 2, reconciled: 1, deferred: 1, rejected: 0 },
        });
    });

    it("does not treat a competing terminal transition as a failed lease release", async () => {
        const f = fixture();
        f.updateExecutionStatus.mockRejectedValueOnce(Object.assign(
            new Error("Execution execution-success is already in state cancelled; cannot transition to success"),
            { code: "EXECUTION_STATE_CONFLICT" },
        ));

        const result = await runRuntimeExecutionReconciliationBatch({
            claimBatch: f.claimBatch,
            releaseLease: f.releaseLease,
            updateExecutionStatus: f.updateExecutionStatus,
            runtimeResolver: f.runtimeResolver,
        });

        expect(result).toMatchObject({
            ok: true,
            value: { claimed: 2, reconciled: 0, deferred: 1, rejected: 1 },
        });
        expect(f.releaseLease).toHaveBeenCalledTimes(1);
        expect(f.releaseLease).toHaveBeenCalledWith({
            executionId: "execution-waiting",
            leaseToken: "lease-2",
            retryAfterMs: 15_000,
            failureCountAction: "reset",
        });
    });

    it("does not release a lease after terminal persistence detects a replaced fencing token", async () => {
        const f = fixture();
        f.updateExecutionStatus.mockRejectedValueOnce(Object.assign(
            new Error("lease replaced"),
            { code: "EXECUTION_LEASE_CONFLICT" },
        ));
        const result = await runRuntimeExecutionReconciliationBatch({
            claimBatch: f.claimBatch,
            releaseLease: f.releaseLease,
            updateExecutionStatus: f.updateExecutionStatus,
            runtimeResolver: f.runtimeResolver,
        });
        expect(result).toMatchObject({ ok: true, value: { claimed: 2, reconciled: 0, deferred: 1, rejected: 1 } });
        expect(f.releaseLease).toHaveBeenCalledTimes(1);
        expect(f.releaseLease).toHaveBeenCalledWith(expect.objectContaining({ executionId: "execution-waiting", leaseToken: "lease-2" }));
    });

    it("releases leases and requests supervisor backoff when a provider is temporarily unavailable", async () => {
        const f = fixture({
            inspect: vi.fn(async () => failure({
                code: "RUNTIME_UNAVAILABLE",
                message: "provider unavailable",
                retryable: true,
            })),
        });
        const result = await runRuntimeExecutionReconciliationBatch({
            claimBatch: f.claimBatch,
            releaseLease: f.releaseLease,
            updateExecutionStatus: f.updateExecutionStatus,
            runtimeResolver: f.runtimeResolver,
        });

        expect(result).toMatchObject({
            ok: false,
            error: { code: "RUNTIME_RECONCILIATION_BATCH_INCOMPLETE", retryable: true },
        });
        expect(f.releaseLease).toHaveBeenCalledTimes(2);
        expect(f.releaseLease).toHaveBeenCalledWith({ executionId: "execution-success", leaseToken: "lease-1", retryAfterMs: 5_000, failureCountAction: "increment" });
        expect(f.releaseLease).toHaveBeenCalledWith({ executionId: "execution-waiting", leaseToken: "lease-2", retryAfterMs: 5_000, failureCountAction: "increment" });
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("records non-retryable reconciliation failures while throttling the next inspection", async () => {
        const f = fixture({
            inspect: vi.fn(async () => failure({
                code: "RUNTIME_EXECUTION_INSPECTION_UNAVAILABLE",
                message: "inspection is not supported",
                retryable: false,
            })),
        });
        const result = await runRuntimeExecutionReconciliationBatch({
            claimBatch: f.claimBatch,
            releaseLease: f.releaseLease,
            updateExecutionStatus: f.updateExecutionStatus,
            runtimeResolver: f.runtimeResolver,
            retryMaxDelayMs: 120_000,
        });

        expect(result).toMatchObject({
            ok: true,
            value: { claimed: 2, reconciled: 0, deferred: 0, rejected: 2 },
        });
        expect(f.releaseLease).toHaveBeenCalledWith({
            executionId: "execution-success",
            leaseToken: "lease-1",
            retryAfterMs: 120_000,
            failureCountAction: "increment",
        });
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("reports an incomplete batch when a fenced lease release is rejected", async () => {
        const f = fixture();
        f.releaseLease.mockResolvedValue(false);

        const result = await runRuntimeExecutionReconciliationBatch({
            claimBatch: f.claimBatch,
            releaseLease: f.releaseLease,
            updateExecutionStatus: f.updateExecutionStatus,
            runtimeResolver: f.runtimeResolver,
        });

        // The terminal success clears its lease atomically; only the still-running claim needs release.
        expect(f.releaseLease).toHaveBeenCalledTimes(1);
        expect(f.releaseLease).toHaveBeenCalledWith(expect.objectContaining({ executionId: "execution-waiting", leaseToken: "lease-2" }));
        expect(result).toMatchObject({
            ok: false,
            error: { code: "RUNTIME_RECONCILIATION_BATCH_INCOMPLETE", retryable: true },
        });
    });

    it("uses capped exponential retry delays and validates retry state", () => {
        expect([0, 1, 2, 3, 4].map(count => calculateRuntimeReconciliationRetryDelay(count, 5_000, 20_000)))
            .toEqual([5_000, 10_000, 20_000, 20_000, 20_000]);
        expect(calculateRuntimeReconciliationRetryDelay(1_000_000, 5_000, 300_000)).toBe(300_000);
        expect(() => calculateRuntimeReconciliationRetryDelay(-1, 5_000, 300_000)).toThrow(RangeError);
    });

    it("renews a long-running provider claim and stops heartbeats when processing completes", async () => {
        vi.useFakeTimers();
        try {
            const f = fixture();
            f.claims.splice(0, f.claims.length, {
                ...f.claims[1]!,
                id: "execution-slow",
                runtimeExecutionId: "runtime-slow",
                runtimeReconciliationLeaseToken: "lease-slow",
            });
            let finishInspection!: (value: Awaited<ReturnType<typeof f.runtime.inspect>>) => void;
            f.runtime.inspect = vi.fn(() => new Promise<Awaited<ReturnType<typeof f.runtime.inspect>>>(resolve => { finishInspection = resolve; }));
            const renewLease = vi.fn(async () => true);
            const batch = runRuntimeExecutionReconciliationBatch({
                claimBatch: f.claimBatch,
                releaseLease: f.releaseLease,
                renewLease,
                updateExecutionStatus: f.updateExecutionStatus,
                runtimeResolver: f.runtimeResolver,
                leaseMs: 3_000,
            });
            await vi.advanceTimersByTimeAsync(1_000);
            expect(renewLease).toHaveBeenCalledWith({
                executionId: "execution-slow",
                leaseToken: "lease-slow",
                leaseMs: 3_000,
            });
            finishInspection(success({
                id: "runtime-slow",
                instanceId: "instance-1",
                status: "waiting" as const,
                providerStatus: "waiting",
            }));
            await batch;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(renewLease).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it("does not release or reschedule a non-terminal claim after lease renewal reports lost ownership", async () => {
        vi.useFakeTimers();
        try {
            const f = fixture();
            f.claims.splice(0, f.claims.length, {
                ...f.claims[1]!,
                id: "execution-lost",
                runtimeExecutionId: "runtime-lost",
                runtimeReconciliationLeaseToken: "lease-lost",
            });
            let finishInspection!: (value: Awaited<ReturnType<typeof f.runtime.inspect>>) => void;
            f.runtime.inspect = vi.fn(() => new Promise(resolve => { finishInspection = resolve; }));
            const renewLease = vi.fn(async () => false);
            const batch = runRuntimeExecutionReconciliationBatch({
                claimBatch: f.claimBatch,
                releaseLease: f.releaseLease,
                renewLease,
                updateExecutionStatus: f.updateExecutionStatus,
                runtimeResolver: f.runtimeResolver,
                leaseMs: 3_000,
            });
            await vi.advanceTimersByTimeAsync(1_000);
            finishInspection(success({
                id: "runtime-lost",
                instanceId: "instance-1",
                status: "waiting" as const,
                providerStatus: "waiting",
            }));
            const result = await batch;
            expect(result).toMatchObject({
                ok: false,
                error: { code: "RUNTIME_RECONCILIATION_BATCH_INCOMPLETE", retryable: true },
            });
            expect(f.releaseLease).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it("does not start provider inspection when no executions are due", async () => {
        const f = fixture();
        f.claimBatch.mockResolvedValue([]);
        const result = await runRuntimeExecutionReconciliationBatch({
            claimBatch: f.claimBatch,
            releaseLease: f.releaseLease,
            updateExecutionStatus: f.updateExecutionStatus,
            runtimeResolver: f.runtimeResolver,
        });
        expect(result).toMatchObject({ ok: true, value: { claimed: 0, reconciled: 0, deferred: 0, rejected: 0 } });
        expect(f.runtime.inspect).not.toHaveBeenCalled();
    });
    it("recovers terminal cancellations through the durable cleanup lease", async () => {
        const f = fixture({
            inspect: vi.fn(async (_instanceId: string, executionId: string) => success({id:executionId,instanceId:"instance-1",status:"running" as const,providerStatus:"running"})),
            cancel: vi.fn(async (_instanceId: string, executionId: string) => success({id:executionId,instanceId:"instance-1",status:"cancelled" as const,providerStatus:"cancelled"})),
        });
        f.claims.splice(0, f.claims.length, {id:"execution-cancelled",workflowId:"workflow-1",userId:"user-1",status:"cancelled",cleanupRequired:true,runtimeProviderId:"xiron",runtimeInstanceId:"instance-1",runtimeExecutionId:"runtime-cancelled",runtimeReconciliationLeaseToken:"cleanup-lease",runtimeReconciliationFailureCount:2});
        const result = await runRuntimeExecutionReconciliationBatch({claimBatch:f.claimBatch,releaseLease:f.releaseLease,updateExecutionStatus:f.updateExecutionStatus,runtimeResolver:f.runtimeResolver});
        expect(f.runtime.cancel).toHaveBeenCalledWith("instance-1","runtime-cancelled","Clarity is recovering a cancelled execution whose provider cleanup was not confirmed");
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
        expect(f.releaseLease).toHaveBeenCalledWith({executionId:"execution-cancelled",leaseToken:"cleanup-lease",failureCountAction:"reset",cleanupCompleted:true});
        expect(result).toMatchObject({ok:true,value:{claimed:1,reconciled:1,rejected:0}});
    });

    it("retains cleanup intent when cancellation is acknowledged but execution remains active", async () => {
        const f = fixture({
            inspect: vi.fn(async (_instanceId: string, executionId: string) => success({id:executionId,instanceId:"instance-1",status:"running" as const,providerStatus:"running"})),
            cancel: vi.fn(async (_instanceId: string, executionId: string) => success({id:executionId,instanceId:"instance-1",status:"running" as const,providerStatus:"cancellation_requested"})),
        });
        f.claims.splice(0, f.claims.length, {id:"execution-cancelled",workflowId:"workflow-1",userId:"user-1",status:"cancelled",cleanupRequired:true,runtimeProviderId:"xiron",runtimeInstanceId:"instance-1",runtimeExecutionId:"runtime-cancelled",runtimeReconciliationLeaseToken:"cleanup-lease",runtimeReconciliationFailureCount:0});
        const result = await runRuntimeExecutionReconciliationBatch({claimBatch:f.claimBatch,releaseLease:f.releaseLease,updateExecutionStatus:f.updateExecutionStatus,runtimeResolver:f.runtimeResolver});
        expect(f.releaseLease).toHaveBeenCalledWith(expect.objectContaining({executionId:"execution-cancelled",leaseToken:"cleanup-lease",failureCountAction:"increment",retryAfterMs:5_000}));
        expect(f.releaseLease).not.toHaveBeenCalledWith(expect.objectContaining({cleanupCompleted:true}));
        expect(result).toMatchObject({ok:false,error:{code:"RUNTIME_RECONCILIATION_BATCH_INCOMPLETE"}});
    });

});
