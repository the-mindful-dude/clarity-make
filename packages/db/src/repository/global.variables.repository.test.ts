import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    calls: [] as string[],
    execute: vi.fn(),
    deleteWhere: vi.fn(),
    insertValues: vi.fn(),
}));

vi.mock("../client.js", () => ({
    db: {
        transaction: (callback: (tx: unknown) => unknown) => mocks.transaction(callback),
    },
}));

import { saveGlobalVariables } from "./global.variables.repository.js";

function createTransaction() {
    return {
        execute: mocks.execute,
        delete: vi.fn(() => ({
            where: mocks.deleteWhere,
        })),
        insert: vi.fn(() => ({
            values: mocks.insertValues,
        })),
    };
}

const variable = {
    id: "variable-1",
    workflowId: "workflow-1",
    key: "API_URL",
    value: "https://example.test",
    type: "string",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

describe("saveGlobalVariables atomic replacement", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.calls = [];
        mocks.execute.mockImplementation(async () => {
            mocks.calls.push("lock");
        });
        mocks.deleteWhere.mockImplementation(async () => {
            mocks.calls.push("delete");
        });
        mocks.insertValues.mockImplementation(async () => {
            mocks.calls.push("insert");
        });
        const tx = createTransaction();
        mocks.transaction.mockImplementation((callback) => callback(tx));
    });

    it("takes a transaction-scoped workflow lock before replacing variables", async () => {
        await expect(saveGlobalVariables("workflow-1", [variable])).resolves.toEqual([variable]);

        expect(mocks.calls).toEqual(["lock", "delete", "insert"]);
        expect(mocks.transaction).toHaveBeenCalledOnce();
    });

    it("rejects duplicate keys before deleting persisted variables", async () => {
        await expect(saveGlobalVariables("workflow-1", [
            variable,
            { ...variable, id: "variable-2", value: "different" },
        ])).rejects.toThrow("Duplicate global variable key: API_URL");

        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(mocks.deleteWhere).not.toHaveBeenCalled();
    });

    it("keeps the replacement transaction valid when clearing all variables", async () => {
        await expect(saveGlobalVariables("workflow-1", [])).resolves.toEqual([]);

        expect(mocks.calls).toEqual(["lock", "delete"]);
        expect(mocks.insertValues).not.toHaveBeenCalled();
    });
});
