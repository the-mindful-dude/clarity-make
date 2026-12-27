import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    selectedRows: [] as Array<Array<{ id: string }>>,
    executionRows: [] as Array<Array<Record<string, unknown>>>,
    executionSelection: undefined as Record<string, unknown> | undefined,
    insertedRows: [{ id: "deployment-1" }],
    insertedValues: undefined as Record<string, unknown> | undefined,
    deploymentListQuery: undefined as Record<string, unknown> | undefined,
    updateReturning: vi.fn(async () => [{ id: "deployment-1" }]),
    updateSetValues: undefined as Record<string, unknown> | undefined,
    updateReturningSelection: undefined as Record<string, unknown> | undefined,
}));

vi.mock("../client.js", () => ({
    db: {
        select: vi.fn((selection: Record<string, unknown>) => {
            mocks.executionSelection = selection;
            return {
                from: vi.fn(() => ({
                    where: vi.fn(() => ({
                        limit: vi.fn(async () => mocks.executionRows.shift() ?? []),
                    })),
                })),
            };
        }),
        transaction: (callback: (tx: unknown) => unknown) => mocks.transaction(callback),
        query: {
            deployedWorkflows: {
                findMany: vi.fn(async (query: Record<string, unknown>) => {
                    mocks.deploymentListQuery = query;
                    return [];
                }),
            },
        },
        update: vi.fn(() => ({
            set: vi.fn((values: Record<string, unknown>) => {
                mocks.updateSetValues = values;
                return {
                    where: vi.fn(() => ({
                        returning: vi.fn((selection: Record<string, unknown>) => {
                            mocks.updateReturningSelection = selection;
                            return mocks.updateReturning();
                        }),
                    })),
                };
            }),
        })),
    },
}));

import {
    DeploymentOwnershipError,
    saveDeployWorkflowData,
    getDeploymentsByUserId,
    activateDeployment,
    deactivateDeployment,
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
        mocks.executionRows = [];
        mocks.executionSelection = undefined;
        mocks.insertedRows = [{ id: "deployment-1" }];
        mocks.insertedValues = undefined;
        mocks.deploymentListQuery = undefined;
        mocks.updateSetValues = undefined;
        mocks.updateReturningSelection = undefined;
        mocks.updateReturning.mockResolvedValue([{ id: "deployment-1" }]);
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

    it("lists deployments with metadata columns only", async () => {
        await getDeploymentsByUserId("user-1");

        expect(mocks.deploymentListQuery?.columns).toEqual({
            id: true,
            workflowId: true,
            name: true,
            private: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
        });
        expect(mocks.deploymentListQuery?.columns).not.toHaveProperty("secretKey");
        expect(mocks.deploymentListQuery?.columns).not.toHaveProperty("nodes");
        expect(mocks.deploymentListQuery?.columns).not.toHaveProperty("edges");
    });

    it.each([
        ["activate", activateDeployment],
        ["deactivate", deactivateDeployment],
    ])("%s returns metadata only", async (_operation, operation) => {
        await operation("workflow-1", "user-1");

        expect(mocks.updateReturningSelection).toBeDefined();
        expect(mocks.updateReturningSelection).toHaveProperty("id");
        expect(mocks.updateReturningSelection).not.toHaveProperty("secretKey");
        expect(mocks.updateReturningSelection).not.toHaveProperty("nodes");
        expect(mocks.updateReturningSelection).not.toHaveProperty("edges");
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


describe("getDeploymentById execution projection", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.executionRows = [];
        mocks.executionSelection = undefined;
    });

    it("loads only the persisted execution contract", async () => {
        const record = {
            id: "deployment-1",
            workflowId: "workflow-1",
            userId: "user-1",
            private: true,
            secretKey: "ciphertext",
            nodes: [],
            edges: [],
        };
        mocks.executionRows = [[record]];

        await expect(getDeploymentById("deployment-1")).resolves.toEqual(record);
        expect(mocks.executionSelection).toEqual({
            id: expect.anything(),
            nodes: expect.anything(),
            edges: expect.anything(),
            userId: expect.anything(),
            secretKey: expect.anything(),
            private: expect.anything(),
            workflowId: expect.anything(),
        });
        expect(mocks.executionSelection).not.toHaveProperty("name");
        expect(mocks.executionSelection).not.toHaveProperty("createdAt");
        expect(mocks.executionSelection).not.toHaveProperty("updatedAt");
    });

    it("returns null when no active owned deployment matches", async () => {
        mocks.executionRows = [[]];
        await expect(getDeploymentById("missing")).resolves.toBeNull();
    });
});
