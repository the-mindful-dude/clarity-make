import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/application/api";
import type { WorkflowRuntimePort, WorkflowRuntimeResolver } from "@repo/application/api";
import { reconcileRuntimeExecution } from "../src/application/runtime-execution-reconciliation.service.js";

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
        inspect: vi.fn(async () => success({
            id: "runtime-execution-1",
            instanceId: "instance-1",
            status: "succeeded" as const,
            providerStatus: "succeeded",
            completedAt: "2026-12-27T18:00:00.000Z",
        })),
        retrieveResult: vi.fn(async () => success({
            executionId: "runtime-execution-1",
            instanceId: "instance-1",
            status: "succeeded" as const,
            output: { value: 42 },
            completedAt: "2026-12-27T18:00:00.000Z",
        })),
        cancel: vi.fn(),
        publishSignal: vi.fn(),
        ...overrides,
    };
    const runtimeResolver: WorkflowRuntimeResolver = {
        resolve: vi.fn(() => success(runtime)),
        list: () => ["xiron"],
    };
    const execution = {
        id: "execution-1",
        workflowId: "workflow-1",
        userId: "user-1",
        status: "running" as const,
        runtimeProviderId: "xiron",
        runtimeInstanceId: "instance-1",
        runtimeExecutionId: "runtime-execution-1",
        result: null,
    };
    const updateExecutionStatus = vi.fn(async (): Promise<{ result?: unknown; finishedAt?: Date }> => ({
        result: { value: 42 },
        finishedAt: new Date("2026-12-27T18:00:00.000Z"),
    }));
    return { runtime, runtimeResolver, execution, updateExecutionStatus };
}

describe("provider runtime execution reconciliation", () => {
    it("passes the worker lease token through to the terminal persistence boundary", async () => {
        const f = fixture();
        f.execution.runtimeReconciliationLeaseToken = "lease-claim-1";
        await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });
        expect(f.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            runtimeReconciliationLeaseToken: "lease-claim-1",
        }), "workflow-1");
    });

    it("persists authoritative terminal result and timestamp from the provider", async () => {
        const f = fixture();
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });

        expect(f.runtime.inspect).toHaveBeenCalledWith("instance-1", "runtime-execution-1");
        expect(f.runtime.retrieveResult).toHaveBeenCalledWith("instance-1", "runtime-execution-1");
        expect(f.updateExecutionStatus).toHaveBeenCalledWith({
            executionId: "execution-1",
            userId: "user-1",
            status: "success",
            result: { value: 42 },
            runtimeProviderStatus: "succeeded",
            finishedAt: new Date("2026-12-27T18:00:00.000Z"),
        }, "workflow-1");
        expect(result).toMatchObject({
            ok: true,
            value: { status: "success", result: { value: 42 }, providerStatus: "succeeded" },
        });
    });

    it("converts thrown provider inspection exceptions into retryable reconciliation failures", async () => {
        const f = fixture({
            inspect: vi.fn(async () => { throw new Error("provider transport reset"); }),
        });
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });

        expect(result).toMatchObject({
            ok: false,
            error: { code: "RUNTIME_EXECUTION_INSPECTION_FAILED", retryable: true },
        });
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("converts thrown provider result retrieval exceptions into retryable failures", async () => {
        const f = fixture({
            retrieveResult: vi.fn(async () => { throw new Error("provider result endpoint reset"); }),
        });
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });

        expect(result).toMatchObject({
            ok: false,
            error: { code: "RUNTIME_RESULT_RETRIEVAL_FAILED", retryable: true },
        });
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("classifies a lost terminal-state compare-and-set as non-retryable", async () => {
        const f = fixture();
        f.updateExecutionStatus.mockRejectedValueOnce(Object.assign(
            new Error("Execution execution-1 is already in state cancelled; cannot transition to success"),
            { code: "EXECUTION_STATE_CONFLICT" },
        ));
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });

        expect(result).toMatchObject({
            ok: false,
            error: { code: "RUNTIME_EXECUTION_STATE_CHANGED", retryable: false },
        });
    });

    it("classifies a replaced reconciliation lease as non-retryable lease loss", async () => {
        const f = fixture();
        f.execution.runtimeReconciliationLeaseToken = "stale-lease";
        f.updateExecutionStatus.mockRejectedValueOnce(Object.assign(
            new Error("Execution execution-1 is no longer owned by this reconciliation lease."),
            { code: "EXECUTION_LEASE_CONFLICT" },
        ));
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });
        expect(result).toMatchObject({
            ok: false,
            error: { code: "RUNTIME_EXECUTION_LEASE_LOST", retryable: false },
        });
    });

    it("does not mutate Clarity state while the provider execution is still running", async () => {
        const f = fixture({
            inspect: vi.fn(async () => success({
                id: "runtime-execution-1",
                instanceId: "instance-1",
                status: "waiting" as const,
                providerStatus: "waiting",
            })),
        });
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });
        expect(result).toMatchObject({ ok: true, value: { status: "running", providerStatus: "waiting" } });
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
        expect(f.runtime.retrieveResult).not.toHaveBeenCalled();
    });

    it("rejects provider identity mismatches without persisting an outcome", async () => {
        const f = fixture({
            inspect: vi.fn(async () => success({
                id: "other-execution",
                instanceId: "instance-1",
                status: "succeeded" as const,
                providerStatus: "succeeded",
            })),
        });
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });
        expect(result).toMatchObject({
            ok: false,
            error: { code: "RUNTIME_EXECUTION_IDENTITY_MISMATCH" },
        });
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("preserves an explicitly null provider output", async () => {
        const f = fixture({
            retrieveResult: vi.fn(async () => success({
                executionId: "runtime-execution-1",
                instanceId: "instance-1",
                status: "succeeded" as const,
                output: null,
            })),
        });
        f.updateExecutionStatus.mockResolvedValue({ result: null });
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });

        expect(f.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({ result: null }), "workflow-1");
        expect(result).toMatchObject({ ok: true, value: { status: "success", result: null } });
    });

    it("preserves an explicitly null result returned by persistence", async () => {
        const f = fixture();
        f.updateExecutionStatus.mockResolvedValue({
            result: null,
            finishedAt: new Date("2026-12-27T18:00:00.000Z"),
        });
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });

        expect(result).toMatchObject({ ok: true, value: { status: "success", result: null } });
    });

    it("omits an invalid provider completion timestamp from the reconciled result", async () => {
        const f = fixture({
            inspect: vi.fn(async () => success({
                id: "runtime-execution-1",
                instanceId: "instance-1",
                status: "succeeded" as const,
                providerStatus: "succeeded",
                completedAt: "not-a-timestamp",
            })),
            retrieveResult: vi.fn(async () => success({
                executionId: "runtime-execution-1",
                instanceId: "instance-1",
                status: "succeeded" as const,
                output: { value: 42 },
                completedAt: "also-invalid",
            })),
        });
        f.updateExecutionStatus.mockResolvedValue({ result: { value: 42 } });
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });

        expect(result).toMatchObject({ ok: true, value: { status: "success" } });
        expect(result.ok && result.value.completedAt).toBeUndefined();
        expect(f.updateExecutionStatus.mock.calls[0]?.[0]).not.toHaveProperty("finishedAt");
    });

    it("rejects a retrieved result whose terminal status differs from inspection", async () => {
        const f = fixture({
            retrieveResult: vi.fn(async () => success({
                executionId: "runtime-execution-1",
                instanceId: "instance-1",
                status: "failed" as const,
                error: { message: "provider failure" },
            })),
        });
        const result = await reconcileRuntimeExecution(f.execution, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });

        expect(result).toMatchObject({
            ok: false,
            error: { code: "RUNTIME_RESULT_STATUS_MISMATCH", retryable: false },
        });
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("does not overwrite an already terminal Clarity outcome", async () => {
        const f = fixture();
        const result = await reconcileRuntimeExecution({
            ...f.execution,
            status: "cancelled",
            result: { reason: "user cancellation" },
        }, {
            runtimeResolver: f.runtimeResolver,
            updateExecutionStatus: f.updateExecutionStatus,
        });
        expect(result).toMatchObject({ ok: true, value: { status: "cancelled" } });
        expect(f.runtime.inspect).not.toHaveBeenCalled();
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
    });
});
