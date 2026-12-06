import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    selectedRows: [] as Array<Array<{ id: string }>>,
    insertedRows: [{ id: "log-1" }],
    updatedRows: [{ id: "log-1" }],
    updateWhere: vi.fn(),
}));

vi.mock("../client.js", () => ({
    db: {
        transaction: (callback: (tx: unknown) => unknown) => mocks.transaction(callback),
        update: () => ({
            set: () => ({
                where: (condition: unknown) => {
                    mocks.updateWhere(condition);
                    return {
                        returning: async () => mocks.updatedRows,
                    };
                },
            }),
        }),
    },
}));

import { createExecutionLog, updateExecutionLog } from "./execution.logs.repository.js";

function createTransaction() {
    const tx = {
        select: vi.fn(() => ({
            from: vi.fn(() => ({
                innerJoin: vi.fn(() => ({
                    where: vi.fn(() => ({
                        limit: vi.fn(async () => mocks.selectedRows.shift() ?? []),
                    })),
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

const validLog = {
    executionId: "execution-1",
    workflowId: "workflow-1",
    userId: "user-1",
    nodeId: "node-1",
    nodeType: "test",
    nodeLabel: "Test",
    status: "running" as const,
    input: {},
    startedAt: new Date("2026-01-01T00:00:00.000Z"),
    order: 0,
};

describe("createExecutionLog tenant ownership", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.selectedRows = [];
        mocks.insertedRows = [{ id: "log-1" }];
        mocks.updatedRows = [{ id: "log-1" }];
        mocks.updateWhere.mockReset();
        const tx = createTransaction();
        mocks.transaction.mockImplementation((callback) => callback(tx));
    });

    it("inserts a log only after verifying execution, workflow, and user match", async () => {
        mocks.selectedRows = [[{ id: "execution-1" }]];

        await expect(createExecutionLog(validLog)).resolves.toEqual({ id: "log-1" });
        expect(mocks.transaction).toHaveBeenCalledOnce();
    });

    it("rejects mismatched or foreign execution ownership without inserting", async () => {
        mocks.selectedRows = [[]];

        await expect(createExecutionLog(validLog)).rejects.toThrow(
            "Execution not found or unauthorized",
        );
    });
});


describe("updateExecutionLog tenant ownership", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.updatedRows = [{ id: "log-1" }];
    });

    it("requires user and workflow context when updating a log", async () => {
        await expect(updateExecutionLog(
            "log-1",
            { status: "success" },
            "user-1",
            "workflow-1",
        )).resolves.toEqual({ id: "log-1" });

        expect(mocks.updateWhere).toHaveBeenCalledOnce();
    });

    it("returns no row when the scoped log tuple does not match", async () => {
        mocks.updatedRows = [];

        await expect(updateExecutionLog(
            "log-1",
            { status: "success" },
            "user-1",
            "workflow-1",
        )).resolves.toBeUndefined();
    });
});
