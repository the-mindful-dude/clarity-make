import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    dispatch: vi.fn(),
    selectedRows: [] as Array<Array<{ id: string }>>,
    insertedRows: [{ id: "execution-1" }],
    updatedRows: [{id:"execution-1",status:"success"}],
    updateSet: undefined as unknown,
    updateWhere: undefined as unknown,
}));

vi.mock("../client.js", () => ({
    db: {
        transaction: (callback: (tx: unknown) => unknown) => mocks.transaction(callback),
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

import { createExecution, ExecutionOwnershipError, updateExecutionStatus } from "./execution.repository.js";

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
            values: vi.fn(() => ({
                returning: vi.fn(async () => mocks.insertedRows),
            })),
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


describe("execution terminal status persistence", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.updatedRows = [{id:"execution-1",status:"success"}];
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

            expect(mocks.updateSet).toMatchObject({status, result: "terminal-result"});
            expect((mocks.updateSet as any).finishedAt).toBeInstanceOf(Date);
            expect(mocks.updateWhere).toBeDefined();
            expect(mocks.dispatch).toHaveBeenCalledOnce();
        },
    );

    it("does not broadcast when a competing terminal transition has already won", async () => {
        mocks.updatedRows = [];
        await expect(updateExecutionStatus({
            executionId: "execution-1",
            userId: "user-1",
            status: "cancelled",
            result: "cancelled",
        }, "workflow-1")).rejects.toThrow("Execution execution-1 not found");
        expect(mocks.dispatch).not.toHaveBeenCalled();
    });
});
