import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    dispatch: vi.fn(),
    selectedRows: [] as Array<Array<{ id: string }>>,
    insertedRows: [{ id: "execution-1" }],
    updatedRows: [{id:"execution-1",status:"success"}] as Array<{id:string;status:string;finishedAt?:Date;result?:unknown}>,
    updateSet: undefined as unknown,
    updateWhere: undefined as unknown,
    metricsProjection: undefined as unknown,
    metricsResult: {total:8,success:2,failed:1,timeout:1,cancelled:1,pending:1,running:2},
    insertValues: undefined as unknown,
    existingRuntimeExecution: undefined as unknown,
    existingExecutionStatus: undefined as unknown,
    expiredLeaseResult: false,
    deleteReturning: [] as Array<{id:string}>,
    deleteWhere: undefined as unknown,
    cleanupPendingCount: 0,
}));

vi.mock("../client.js", () => ({
    db: {
        select: vi.fn((projection: unknown) => {
            mocks.metricsProjection = projection;
            const isLeaseExpiryProjection = Boolean(projection && typeof projection === "object" && "expired" in projection);
            const isCleanupCountProjection = Boolean(projection && typeof projection === "object" && "cleanupPendingCount" in projection);
            return {from: vi.fn(() => ({where: vi.fn(async () => isLeaseExpiryProjection
                ? [{ expired: mocks.expiredLeaseResult }]
                : isCleanupCountProjection
                    ? [{ cleanupPendingCount: mocks.cleanupPendingCount }]
                    : [mocks.metricsResult])}))};
        }),
        query: {
            executions: {
                findFirst: vi.fn(async () => mocks.existingRuntimeExecution ?? mocks.existingExecutionStatus),
            },
        },
        transaction: (callback: (tx: unknown) => unknown) => mocks.transaction(callback),
        delete: vi.fn(() => ({ where: vi.fn((condition: unknown) => { mocks.deleteWhere = condition; return { returning: vi.fn(async () => mocks.deleteReturning) }; }) })),
        update: vi.fn(() => ({
            set: vi.fn((values: unknown) => {
                mocks.updateSet = values;
                return {where: vi.fn((condition: unknown) => {
                    mocks.updateWhere = condition;
                    return {returning: vi.fn(async () => mocks.updatedRows)};
                })};
            }),
        })),
    },
}));

vi.mock("../realtime/workflowBroadcast.js", () => ({
    workflowRuntimeBroadcast: () => ({ dispatch: mocks.dispatch }),
}));

import { attachRuntimeExecutionIdentity, createExecution, ExecutionActiveDeletionError, ExecutionCleanupPendingDeletionError, ExecutionLeaseConflictError, ExecutionOwnershipError, ExecutionStateConflictError, deleteExecution, deleteExecutionsByWorkflow, getExecutionMetrics, updateExecutionStatus } from "./execution.repository.js";

function createTransaction() {
    const tx = {
        select: vi.fn(() => ({
            from: vi.fn(() => ({
                where: vi.fn(() => ({
                    limit: vi.fn(async () => mocks.selectedRows.shift() ?? []),
                })),
            })),
        })),
        insert: vi.fn(() => ({
            values: vi.fn((values: unknown) => {
                mocks.insertValues = values;
                return {
                returning: vi.fn(async () => mocks.insertedRows),
            }; }),
        })),
    };
    return tx;
}

describe("createExecution tenant ownership", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.selectedRows = [];
        mocks.insertedRows = [{ id: "execution-1" }];
        const tx = createTransaction();
        mocks.transaction.mockImplementation((callback) => callback(tx));
        mocks.dispatch.mockResolvedValue(undefined);
    });

    it("creates and broadcasts only after confirming workflow and version ownership", async () => {
        mocks.selectedRows = [[{ id: "workflow-1" }], [{ id: "version-1" }]];

        const result = await createExecution({
            workflowId: "workflow-1",
            workflowVersionId: "version-1",
            userId: "user-1",
        });

        expect(result).toEqual({ id: "execution-1" });
        expect(mocks.insertValues).toMatchObject({status: "pending"});
        expect(mocks.transaction).toHaveBeenCalledOnce();
        expect(mocks.dispatch).toHaveBeenCalledOnce();
    });

    it("rejects a workflow not owned by the caller before inserting", async () => {
        mocks.selectedRows = [[]];

        await expect(createExecution({
            workflowId: "foreign-workflow",
            userId: "user-1",
        })).rejects.toBeInstanceOf(ExecutionOwnershipError);

        expect(mocks.dispatch).not.toHaveBeenCalled();
    });

    it("rejects a workflow version belonging to another workflow", async () => {
        mocks.selectedRows = [[{ id: "workflow-1" }], []];

        await expect(createExecution({
            workflowId: "workflow-1",
            workflowVersionId: "foreign-version",
            userId: "user-1",
        })).rejects.toThrow("Workflow version not found or unauthorized");

        expect(mocks.dispatch).not.toHaveBeenCalled();
    });
});



describe("runtime execution identity persistence", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.updatedRows = [{ id: "execution-1", status: "running" }];
        mocks.updateSet = undefined;
        mocks.updateWhere = undefined;
        mocks.existingRuntimeExecution = undefined;
        mocks.existingExecutionStatus = undefined;
    });

    it("attaches provider, instance, and execution identities to an owned active execution", async () => {
        await attachRuntimeExecutionIdentity({
            executionId: "execution-1",
            userId: "user-1",
            workflowId: "workflow-1",
            providerId: "xiron",
            instanceId: "instance-1",
            runtimeExecutionId: "runtime-execution-1",
            providerStatus: "running",
        });

        expect(mocks.updateSet).toEqual({
            runtimeProviderId: "xiron",
            runtimeInstanceId: "instance-1",
            runtimeExecutionId: "runtime-execution-1",
            runtimeProviderStatus: "running",
            runtimeCleanupRequired: expect.anything(),
        });
        expect(mocks.updateWhere).toBeDefined();
    });

    it("allows identity attachment after cancellation without changing the terminal state", async () => {
        mocks.updatedRows = [{ id: "execution-1", status: "cancelled" }];
        const result = await attachRuntimeExecutionIdentity({
            executionId: "execution-1", userId: "user-1", workflowId: "workflow-1",
            providerId: "xiron", instanceId: "instance-1",
            runtimeExecutionId: "runtime-execution-1", providerStatus: "running",
        });
        expect(result).toMatchObject({ status: "cancelled" });
        expect(mocks.updateSet).toMatchObject({ runtimeProviderId: "xiron", runtimeExecutionId: "runtime-execution-1" });
        // Identity attachment must not set status or clear a terminal state.
        expect(mocks.updateSet).not.toHaveProperty("status");
        expect(mocks.updateSet).toHaveProperty("runtimeCleanupRequired");
    });

    it("attaches a previously unknown provider identity after a terminal transition", async () => {
        mocks.updatedRows = [{ id: "execution-1", status: "cancelled" }];
        const result = await attachRuntimeExecutionIdentity({
            executionId: "execution-1", userId: "user-1", workflowId: "workflow-1",
            providerId: "xiron", instanceId: "instance-1",
            runtimeExecutionId: "runtime-execution-1", providerStatus: "running",
        });
        expect(result).toMatchObject({ status: "cancelled" });
        expect(mocks.updateSet).toMatchObject({
            runtimeProviderId: "xiron", runtimeInstanceId: "instance-1",
            runtimeExecutionId: "runtime-execution-1", runtimeProviderStatus: "running",
            });
        expect(mocks.updateSet).toHaveProperty("runtimeCleanupRequired");
        expect(mocks.updateWhere).toBeDefined();
    });

    it("returns an existing identical identity idempotently when the execution is already terminal", async () => {
        mocks.updatedRows = [];
        mocks.existingRuntimeExecution = {
            id: "execution-1",
            runtimeProviderId: "xiron",
            runtimeInstanceId: "instance-1",
            runtimeExecutionId: "runtime-execution-1",
            status: "success",
        };
        const result = await attachRuntimeExecutionIdentity({
            executionId: "execution-1",
            userId: "user-1",
            workflowId: "workflow-1",
            providerId: "xiron",
            instanceId: "instance-1",
            runtimeExecutionId: "runtime-execution-1",
            providerStatus: "succeeded",
        });
        expect(result).toBe(mocks.existingRuntimeExecution);
    });

    it("rejects a conflicting or unauthorized runtime identity", async () => {
        mocks.updatedRows = [];
        mocks.existingRuntimeExecution = {
            id: "execution-1",
            runtimeProviderId: "xiron",
            runtimeInstanceId: "instance-other",
            runtimeExecutionId: "runtime-execution-other",
        };
        await expect(attachRuntimeExecutionIdentity({
            executionId: "execution-1",
            userId: "attacker",
            workflowId: "workflow-1",
            providerId: "xiron",
            instanceId: "instance-1",
            runtimeExecutionId: "runtime-execution-1",
            providerStatus: "running",
        })).rejects.toThrow("cannot accept the supplied runtime identity");
    });
});

describe("execution terminal status persistence", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.existingRuntimeExecution = undefined;
        mocks.existingExecutionStatus = undefined;
        mocks.expiredLeaseResult = false;
        mocks.updatedRows = [{id:"execution-1",status:"success",finishedAt:new Date("2026-12-27T00:00:00.000Z"),result:"terminal-result"}];
        mocks.updateSet = undefined;
        mocks.updateWhere = undefined;
        mocks.dispatch.mockResolvedValue(undefined);
    });

    it.each(["success", "failed", "timeout", "cancelled"] as const)(
        "persists %s as a terminal state with a completion timestamp", async (status) => {
            await updateExecutionStatus({
                executionId: "execution-1",
                userId: "user-1",
                status,
                result: "terminal-result",
            }, "workflow-1");

            expect(mocks.updateSet).toMatchObject({
                status,
                result: "terminal-result",
                runtimeReconciliationLeaseToken: null,
                runtimeReconciliationLeaseUntil: null,
            });
            expect((mocks.updateSet as any).finishedAt).toBeInstanceOf(Date);
            expect(mocks.updateWhere).toBeDefined();
            expect(mocks.dispatch).toHaveBeenCalledOnce();
            expect(mocks.dispatch).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
                payload: expect.objectContaining({finishedAt: (mocks.updatedRows[0] as any).finishedAt}),
            }));
            if (status === "cancelled") expect(mocks.updateSet).toHaveProperty("runtimeCleanupRequired");
            else expect(mocks.updateSet).not.toHaveProperty("runtimeCleanupRequired");
        },
    );

    it("classifies an expired matching lease using the PostgreSQL clock", async () => {
        mocks.updatedRows = [];
        mocks.existingExecutionStatus = {
            id: "execution-1",
            status: "running",
            runtimeReconciliationLeaseToken: "lease-1",
            runtimeReconciliationLeaseUntil: new Date("2099-01-01T00:00:00.000Z"),
        };
        mocks.expiredLeaseResult = true;
        await expect(updateExecutionStatus({
            executionId: "execution-1",
            userId: "user-1",
            status: "success",
            runtimeReconciliationLeaseToken: "lease-1",
        }, "workflow-1")).rejects.toBeInstanceOf(ExecutionLeaseConflictError);
        expect(mocks.metricsProjection).toHaveProperty("expired");
    });

    it("does not allow a pending update to reset an active or terminal execution", async () => {
        mocks.updatedRows = [];
        mocks.existingExecutionStatus = { id: "execution-1", status: "running" };
        await expect(updateExecutionStatus({
            executionId: "execution-1",
            userId: "user-1",
            status: "pending",
        }, "workflow-1")).rejects.toMatchObject({
            code: "EXECUTION_STATE_CONFLICT",
            currentStatus: "running",
        });

        mocks.existingExecutionStatus = { id: "execution-1", status: "success" };
        await expect(updateExecutionStatus({
            executionId: "execution-1",
            userId: "user-1",
            status: "pending",
        }, "workflow-1")).rejects.toMatchObject({
            code: "EXECUTION_STATE_CONFLICT",
            currentStatus: "success",
        });
        expect(mocks.dispatch).not.toHaveBeenCalled();
    });

    it("does not allow a late running transition to replace a terminal outcome", async () => {
        mocks.updatedRows = [];
        mocks.existingExecutionStatus = { id: "execution-1", status: "cancelled" };
        await expect(updateExecutionStatus({
            executionId: "execution-1",
            userId: "user-1",
            status: "running",
        }, "workflow-1")).rejects.toMatchObject({
            name: "ExecutionStateConflictError",
            code: "EXECUTION_STATE_CONFLICT",
            currentStatus: "cancelled",
        });
        expect(mocks.updateSet).toMatchObject({status: "running"});
        expect(mocks.updateWhere).toBeDefined();
        expect(mocks.dispatch).not.toHaveBeenCalled();
    });

    it("keeps missing and unauthorized executions distinct from transition conflicts", async () => {
        mocks.updatedRows = [];
        mocks.existingExecutionStatus = undefined;
        await expect(updateExecutionStatus({
            executionId: "missing-execution",
            userId: "user-1",
            status: "success",
        }, "workflow-1")).rejects.toThrow("Execution missing-execution not found");
        expect(mocks.dispatch).not.toHaveBeenCalled();
    });

    it("rejects terminal persistence when the reconciliation lease token has been replaced", async () => {
        mocks.updatedRows = [];
        mocks.existingExecutionStatus = { id: "execution-1", status: "running", runtimeReconciliationLeaseToken: "lease-new" };
        await expect(updateExecutionStatus({
            executionId: "execution-1",
            userId: "user-1",
            status: "success",
            runtimeReconciliationLeaseToken: "lease-old",
        }, "workflow-1")).rejects.toBeInstanceOf(ExecutionLeaseConflictError);
        expect(mocks.dispatch).not.toHaveBeenCalled();
    });

    it("rejects terminal persistence when the matching lease has expired", async () => {
        mocks.updatedRows = [];
        mocks.existingExecutionStatus = {
            id: "execution-1",
            status: "running",
            runtimeReconciliationLeaseToken: "lease-current",
            runtimeReconciliationLeaseUntil: new Date(Date.now() - 1_000),
        };
        mocks.expiredLeaseResult = true;

        await expect(updateExecutionStatus({
            executionId: "execution-1",
            userId: "user-1",
            status: "success",
            runtimeReconciliationLeaseToken: "lease-current",
        }, "workflow-1")).rejects.toBeInstanceOf(ExecutionLeaseConflictError);

        expect(mocks.updateWhere).toBeDefined();
        expect(mocks.dispatch).not.toHaveBeenCalled();
    });

    it("does not broadcast when a competing terminal transition has already won", async () => {
        mocks.updatedRows = [];
        mocks.existingExecutionStatus = { id: "execution-1", status: "success" };
        await expect(updateExecutionStatus({
            executionId: "execution-1",
            userId: "user-1",
            status: "cancelled",
            result: "cancelled",
        }, "workflow-1")).rejects.toBeInstanceOf(ExecutionStateConflictError);
        expect(mocks.dispatch).not.toHaveBeenCalled();
    });
});


describe("execution lifecycle metrics", () => {
    it("returns separate counts for queued, active, and every terminal outcome", async () => {
        const metrics = await getExecutionMetrics("user-1");
        expect(metrics).toEqual({total:8,success:2,failed:1,timeout:1,cancelled:1,pending:1,running:2});
        expect(mocks.metricsProjection).toBeDefined();
    });
});


describe("execution deletion lifecycle guards", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.deleteReturning = [];
        mocks.deleteWhere = undefined;
        mocks.existingExecutionStatus = undefined;
        mocks.cleanupPendingCount = 0;
    });

    it("refuses to delete an active execution so provider work cannot become orphaned", async () => {
        mocks.existingExecutionStatus = { id: "execution-1", status: "running" };
        await expect(deleteExecution("user-1", "execution-1"))
            .rejects.toBeInstanceOf(ExecutionActiveDeletionError);
        expect(mocks.deleteWhere).toBeDefined();
    });

    it("refuses to delete a cancelled execution while provider cleanup is outstanding", async () => {
        mocks.existingExecutionStatus = { id: "execution-1", status: "cancelled", runtimeCleanupRequired: true };
        await expect(deleteExecution("user-1", "execution-1"))
            .rejects.toBeInstanceOf(ExecutionCleanupPendingDeletionError);
        expect(mocks.deleteWhere).toBeDefined();
    });
    it("deletes terminal executions using a status-guarded database predicate", async () => {
        mocks.deleteReturning = [{ id: "execution-1" }];
        await expect(deleteExecution("user-1", "execution-1")).resolves.toEqual({ id: "execution-1" });
        expect(mocks.deleteWhere).toBeDefined();
    });

    it("bulk-deletes terminal history but reports and preserves provider-cleanup rows", async () => {
        mocks.deleteReturning = [{ id: "execution-1" }, { id: "execution-2" }];
        mocks.cleanupPendingCount = 1;
        await expect(deleteExecutionsByWorkflow("user-1", "workflow-1"))
            .resolves.toEqual({ deletedCount: 2, cleanupPendingCount: 1 });
        expect(mocks.deleteWhere).toBeDefined();
    });
    it("persists cleanup intent when cancellation wins after provider identity is attached", async () => {
        mocks.updatedRows = [{id:"execution-1",status:"cancelled"}];
        await updateExecutionStatus({executionId:"execution-1",userId:"user-1",status:"cancelled"},"workflow-1");
        expect(mocks.updateSet).toHaveProperty("runtimeCleanupRequired");
    });

});
