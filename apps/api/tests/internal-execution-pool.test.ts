import { describe, expect, it, vi } from "vitest";
import { ExecutionPool } from "@neuron/runtime";
import { InternalExecutionService } from "../src/application/internal-execution.service";

describe("InternalExecutionService bounded execution", () => {
    it("submits work to the pool and persists successful completion", async () => {
        let complete!: () => void;
        const terminal = new Promise<void>(resolve => { complete = resolve; });
        const updateExecutionStatus = vi.fn(async (params: any) => { if (params.status === "success") complete(); });
        const service = new InternalExecutionService({
            createExecution: async () => ({ id: "execution-1" }),
            executeWorkflow: async command => {
                expect(command.signal).toBeInstanceOf(AbortSignal);
                return { response: null, nodesContext: {}, globalVariables: {} };
            },
            updateExecutionStatus
        }, new ExecutionPool({ maxConcurrentExecutions: 1 }));

        await expect(service.start({
            workflowId: "workflow-1",
            userId: "user-1",
            graph: { nodes: [], edges: [] },
            request: {}
        })).resolves.toEqual({ ok: true, executionId: "execution-1" });

        await terminal;
        expect(updateExecutionStatus).toHaveBeenNthCalledWith(1, expect.objectContaining({status: "running"}), "workflow-1");
        expect(updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-1",
            status: "success",
            userId: "user-1"
        }), "workflow-1");
    });

    it("keeps queued executions pending until a worker slot is available", async () => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const pool = new ExecutionPool({maxConcurrentExecutions: 1, maxQueuedExecutions: 1});
        pool.submit("occupying-execution", async () => { await gate; });
        const updateExecutionStatus = vi.fn(async () => undefined);
        const service = new InternalExecutionService({
            createExecution: async () => ({id: "queued-execution"}),
            executeWorkflow: async () => ({response: null, nodesContext: {}, globalVariables: {}}),
            updateExecutionStatus,
        }, pool);

        await expect(service.start({
            workflowId: "queued-workflow",
            userId: "queued-user",
            graph: {nodes: [], edges: []},
            request: {},
        })).resolves.toEqual({ok: true, executionId: "queued-execution"});

        expect(updateExecutionStatus).not.toHaveBeenCalled();
        release();
        await vi.waitFor(() => expect(updateExecutionStatus).toHaveBeenCalledWith(
            expect.objectContaining({executionId: "queued-execution", status: "running"}),
            "queued-workflow",
        ));
        await vi.waitFor(() => expect(updateExecutionStatus).toHaveBeenCalledWith(
            expect.objectContaining({executionId: "queued-execution", status: "success"}),
            "queued-workflow",
        ));
    });

    it("returns a retryable pool-full result and persists failure", async () => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const pool = new ExecutionPool({ maxConcurrentExecutions: 1, maxQueuedExecutions: 0 });
        pool.submit("occupied", async () => { await gate; });
        const updateExecutionStatus = vi.fn(async () => undefined);
        const service = new InternalExecutionService({
            createExecution: async () => ({ id: "execution-2" }),
            executeWorkflow: async () => ({ response: null, nodesContext: {}, globalVariables: {} }),
            updateExecutionStatus
        }, pool);

        await expect(service.start({
            workflowId: "workflow-2",
            userId: "user-2",
            graph: { nodes: [], edges: [] },
            request: {}
        })).resolves.toEqual({ ok: false, reason: "execution_pool_full" });

        expect(updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-2",
            status: "failed",
            result: "Execution pool is full"
        }), "workflow-2");
        release();
    });

    it("exposes cancellation by execution id", async () => {
        let observedSignal!: AbortSignal;
        let failed!: () => void;
        const failure = new Promise<void>(resolve => { failed = resolve; });
        const updateExecutionStatus = vi.fn(async (params: any) => { if (params.status === "cancelled") failed(); });
        const service = new InternalExecutionService({
            createExecution: async () => ({ id: "execution-3" }),
            executeWorkflow: async command => new Promise<any>((_, reject) => {
                observedSignal = command.signal!;
                if (observedSignal.aborted) return reject(observedSignal.reason);
                observedSignal.addEventListener("abort", () => reject(observedSignal.reason), { once: true });
            }),
            updateExecutionStatus
        }, new ExecutionPool({ maxConcurrentExecutions: 1 }));

        await service.start({
            workflowId: "workflow-3",
            userId: "user-3",
            graph: { nodes: [], edges: [] },
            request: {}
        });

        await vi.waitFor(() => expect(observedSignal).toBeDefined());
        expect(service.cancel("execution-3")).toBe(true);
        await failure;
        expect(observedSignal.aborted).toBe(true);
        expect(updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-3",
            status: "cancelled"
        }), "workflow-3");
    });
});


describe("InternalExecutionService deadline outcomes", () => {
    it("persists a deadline as timeout rather than generic failure", async () => {
        vi.stubEnv("WORKFLOW_EXECUTION_TIMEOUT_MS", "5");
        let observedSignal!: AbortSignal;
        const updateExecutionStatus = vi.fn(async () => undefined);
        const service = new InternalExecutionService({
            createExecution: async () => ({id:"execution-timeout"}),
            executeWorkflow: async command => new Promise<any>((_, reject) => {
                observedSignal = command.signal!;
                if (observedSignal.aborted) return reject(observedSignal.reason);
                observedSignal.addEventListener("abort", () => reject(observedSignal.reason), {once:true});
            }),
            updateExecutionStatus,
        }, new ExecutionPool({maxConcurrentExecutions:1}));

        await service.start({workflowId:"workflow-timeout",userId:"user-1",graph:{nodes:[],edges:[]},request:{}});
        await vi.waitFor(() => expect(updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({status: "timeout"}), "workflow-timeout"));
        expect(observedSignal.aborted).toBe(true);
        expect(updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId:"execution-timeout",status:"timeout",userId:"user-1",
        }),"workflow-timeout");
        vi.unstubAllEnvs();
    });
});
