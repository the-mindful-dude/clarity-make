import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    selectedRows: [] as Array<Array<{ id: string }>>,
    insertedRows: [{ id: "deployment-1" }],
    insertedValues: undefined as Record<string, unknown> | undefined,
}));

vi.mock("../client.js", () => ({
    db: {
        transaction: (callback: (tx: unknown) => unknown) => mocks.transaction(callback),
    },
}));

import {
    DeploymentOwnershipError,
    saveDeployWorkflowData,
} from "./deployed.workflow.repository.js";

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
            values: vi.fn((values: Record<string, unknown>) => {
                mocks.insertedValues = values;
                return {
                    returning: vi.fn(async () => mocks.insertedRows),
                };
            }),
        })),
    };
    return tx;
}

const deploymentInput = {
    id: "deployment-fixed-id",
    userId: "user-1",
    name: "Production",
    nodes: [],
    edges: [],
    secretKey: "encrypted-key",
    private: true,
    isActive: true,
};

describe("saveDeployWorkflowData tenant ownership", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.selectedRows = [];
        mocks.insertedRows = [{ id: "deployment-1" }];
        mocks.insertedValues = undefined;
        const tx = createTransaction();
        mocks.transaction.mockImplementation((callback) => callback(tx));
    });

    it("creates a deployment for a workflow owned by the authenticated user", async () => {
        mocks.selectedRows = [[{ id: "workflow-1" }]];

        await expect(saveDeployWorkflowData("workflow-1", deploymentInput as any))
            .resolves.toEqual({ id: "deployment-1" });

        expect(mocks.insertedValues).toMatchObject({
            id: "deployment-fixed-id",
            workflowId: "workflow-1",
            userId: "user-1",
            name: "Production",
        });
    });

    it("rejects a foreign workflow before inserting a deployment", async () => {
        mocks.selectedRows = [[]];

        await expect(saveDeployWorkflowData("foreign-workflow", deploymentInput as any))
            .rejects.toBeInstanceOf(DeploymentOwnershipError);

        expect(mocks.insertedValues).toBeUndefined();
    });

    it("does not persist caller-supplied fields outside the deployment allowlist", async () => {
        mocks.selectedRows = [[{ id: "workflow-1" }]];

        await saveDeployWorkflowData("workflow-1", {
            ...deploymentInput,
            role: "admin",
            createdAt: new Date("2000-01-01T00:00:00.000Z"),
        } as any);

        expect(mocks.insertedValues).not.toHaveProperty("role");
        expect(mocks.insertedValues?.createdAt).not.toEqual(
            new Date("2000-01-01T00:00:00.000Z"),
        );
    });
});
