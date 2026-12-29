import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/application/api";
import type { WorkflowRuntimePort, WorkflowRuntimeResolver } from "@repo/application/api";
import { cancelRuntimeExecution } from "../src/application/runtime-execution-cancellation.service.js";

type FixtureExecution = {
    id: string; workflowId: string; userId: string;
    status: "pending" | "running" | "success" | "failed" | "timeout" | "cancelled";
    runtimeProviderId: string | null; runtimeInstanceId: string | null; runtimeExecutionId: string | null;
};

function fixture(overrides: Partial<FixtureExecution> = {}) {
    const execution: FixtureExecution = {
        id: "execution-1", workflowId: "workflow-1", userId: "owner-1", status: "running" as const,
        runtimeProviderId: "provider-a", runtimeInstanceId: "instance-1", runtimeExecutionId: "runtime-1",
        ...overrides,
    };
    const runtime = {
        providerId: "provider-a",
        capabilities: { artifactRegistration: true, instanceProvisioning: true, detachedExecution: true, executionInspection: true, resultRetrieval: true, cancellation: true, signals: true, eventStreaming: false },
        cancel: vi.fn(async () => success({ id: "runtime-1", instanceId: "instance-1", status: "cancelled" as const, providerStatus: "cancelled" })),
    } as unknown as WorkflowRuntimePort;
    const runtimeResolver = { resolve: vi.fn(() => success(runtime)), list: () => ["provider-a"] } as unknown as WorkflowRuntimeResolver;
    const getExecutionById = vi.fn(async () => execution);
    const updateExecutionStatus = vi.fn(async () => ({}));
    return { execution, runtime, runtimeResolver, getExecutionById, updateExecutionStatus };
}

describe("provider-backed execution cancellation", () => {
    it("cancels the exact persisted provider identity and persists a confirmed terminal state", async () => {
        const f = fixture();
        const result = await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1", reason: "requested" }, f);
        expect(result).toMatchObject({ ok: true, status: 200, body: { status: "cancelled" } });
        expect(f.runtime.cancel).toHaveBeenCalledWith("instance-1", "runtime-1", "requested");
        expect(f.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-1", userId: "owner-1", status: "cancelled", runtimeProviderStatus: "cancelled",
        }), "workflow-1");
    });

    it("does not reveal executions outside the owner's scope", async () => {
        const f = fixture();
        f.getExecutionById.mockResolvedValueOnce(null as never);
        const result = await cancelRuntimeExecution({ executionId: "execution-1", userId: "other-user" }, f);
        expect(result).toMatchObject({ ok: false, status: 404 });
        expect(f.runtime.cancel).not.toHaveBeenCalled();
    });

    it("rejects terminal executions without contacting the provider", async () => {
        const f = fixture({ status: "success" });
        const result = await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1" }, f);
        expect(result).toMatchObject({ ok: false, status: 409, code: "EXECUTION_NOT_ACTIVE" });
        expect(f.runtime.cancel).not.toHaveBeenCalled();
    });

    it("rejects incomplete runtime identities and unavailable capabilities", async () => {
        const incomplete = fixture({ runtimeExecutionId: null });
        expect(await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1" }, incomplete))
            .toMatchObject({ ok: false, code: "RUNTIME_EXECUTION_REFERENCE_INCOMPLETE" });
        const unavailable = fixture();
        (unavailable.runtime.capabilities as any).cancellation = false;
        expect(await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1" }, unavailable))
            .toMatchObject({ ok: false, code: "RUNTIME_CANCELLATION_UNAVAILABLE" });
    });

    it("reconciles a provider completion that wins while cancellation is in flight", async () => {
        const f = fixture();
        (f.runtime.cancel as any).mockResolvedValueOnce(success({
            id: "runtime-1", instanceId: "instance-1", status: "succeeded", providerStatus: "succeeded",
        }));
        const reconcileTerminalExecution = vi.fn(async () => ({ status: "success" as const, result: { paid: true }, providerStatus: "succeeded" }));
        const result = await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1" }, {
            ...f, reconcileTerminalExecution,
        });
        expect(reconcileTerminalExecution).toHaveBeenCalledWith(f.execution);
        expect(result).toMatchObject({ ok: true, status: 200, body: { status: "success", runtimeStatus: "succeeded", result: { paid: true } } });
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("keeps asynchronous cancellation accepted when terminal reconciliation is unavailable", async () => {
        const f = fixture();
        (f.runtime.cancel as any).mockResolvedValueOnce(success({
            id: "runtime-1", instanceId: "instance-1", status: "succeeded", providerStatus: "succeeded",
        }));
        const result = await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1" }, {
            ...f, reconcileTerminalExecution: vi.fn(async () => undefined),
        });
        expect(result).toMatchObject({ ok: true, status: 202, body: { accepted: true, runtimeStatus: "succeeded" } });
    });

    it("returns accepted for asynchronous provider cancellation without prematurely terminating Clarity state", async () => {
        const f = fixture();
        (f.runtime.cancel as any).mockResolvedValueOnce(success({
            id: "runtime-1", instanceId: "instance-1", status: "running", providerStatus: "cancellation_requested",
        }));
        const result = await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1" }, f);
        expect(result).toMatchObject({ ok: true, status: 202, body: { accepted: true } });
        expect(f.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("rejects mismatched provider identities and preserves a concurrent terminal winner", async () => {
        const mismatch = fixture();
        (mismatch.runtime.cancel as any).mockResolvedValueOnce(success({
            id: "other-runtime", instanceId: "instance-1", status: "cancelled", providerStatus: "cancelled",
        }));
        expect(await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1" }, mismatch))
            .toMatchObject({ ok: false, status: 502, code: "RUNTIME_EXECUTION_IDENTITY_MISMATCH" });

        const raced = fixture();
        raced.updateExecutionStatus.mockRejectedValueOnce(new Error("terminal transition lost"));
        raced.getExecutionById.mockResolvedValueOnce(raced.execution).mockResolvedValueOnce({ ...raced.execution, status: "success" } as never);
        expect(await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1" }, raced))
            .toMatchObject({ ok: false, status: 409, code: "EXECUTION_STATE_CHANGED" });
    });

    it("treats a previously cancelled execution as idempotent", async () => {
        const f = fixture({ status: "cancelled" });
        expect(await cancelRuntimeExecution({ executionId: "execution-1", userId: "owner-1" }, f))
            .toMatchObject({ ok: true, status: 200, body: { idempotent: true } });
        expect(f.runtime.cancel).not.toHaveBeenCalled();
    });
});
