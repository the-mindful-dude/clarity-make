import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    selectedRows: [] as Array<Array<{ id: string }>>,
    workflowVersionRows: [] as Array<Record<string, unknown> | undefined>,
    runtimeArtifactRows: [] as Array<Record<string, unknown> | undefined>,
    executionRows: [] as Array<Array<Record<string, unknown>>>,
    executionSelection: undefined as Record<string, unknown> | undefined,
    executionJoins: [] as Array<{table: unknown; condition: unknown}>,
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
            const chain: any = {
                from: vi.fn(() => chain),
                leftJoin: vi.fn((table: unknown, condition: unknown) => {
                    mocks.executionJoins.push({table, condition});
                    return chain;
                }),
                where: vi.fn(() => chain),
                limit: vi.fn(async () => mocks.executionRows.shift() ?? []),
            };
            return chain;
        }),
        transaction: (callback: (tx: unknown) => unknown) => mocks.transaction(callback),
        query: {
            workflowVersions: { findFirst: vi.fn(async () => mocks.workflowVersionRows.shift() ?? null) },
            workflowRuntimeArtifacts: { findFirst: vi.fn(async () => mocks.runtimeArtifactRows.shift() ?? null) },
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
    getDeploymentById,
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
        query: {
            workflowVersions: { findFirst: vi.fn(async () => mocks.workflowVersionRows.shift() ?? null) },
            workflowRuntimeArtifacts: { findFirst: vi.fn(async () => mocks.runtimeArtifactRows.shift() ?? null) },
        },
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
    nodes: [{ id: "n1", type: "task", config: { value: 1 } }],
    edges: [],
    secretKey: "encrypted-key",
    private: true,
    isActive: true,
};

describe("saveDeployWorkflowData tenant ownership", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.selectedRows = [];
        mocks.workflowVersionRows = [];
        mocks.runtimeArtifactRows = [];
        mocks.executionRows = [];
        mocks.executionSelection = undefined;
        mocks.executionJoins = [];
        mocks.insertedRows = [{ id: "deployment-1" }];
        mocks.insertedValues = undefined;
        mocks.deploymentListQuery = undefined;
        mocks.updateSetValues = undefined;
        mocks.updateReturningSelection = undefined;
        mocks.updateReturning.mockResolvedValue([{ id: "deployment-1" }]);
        const tx = createTransaction();
        mocks.transaction.mockImplementation((callback) => callback(tx));
    });


    it("loads the immutable provider artifact reference only for the execution read", async () => {
        mocks.executionRows = [[{
            id: "deployment-1",
            workflowId: "workflow-1",
            workflowVersionId: "version-7",
            runtimeArtifactId: "mapping-7",
            userId: "user-1",
            private: false,
            secretKey: null,
            nodes: [{ id: "n1", type: "task", config: {} }],
            edges: [],
            runtimeProviderId: "xiron",
            runtimeArtifactExternalId: "assembly-7",
            runtimeArtifactRevision: "7",
            runtimeArtifactDigest: "sha256:provider-digest",
            runtimeArtifactMetadata: { registrationStatus: "registered" },
        }]];
        const deployment = await getDeploymentById("deployment-1");
        expect(deployment).toMatchObject({
            workflowVersionId: "version-7",
            runtimeArtifactId: "mapping-7",
            runtimeArtifact: {
                provider: "xiron",
                artifactId: "assembly-7",
                revision: "7",
                digest: "sha256:provider-digest",
                metadata: { registrationStatus: "registered" },
            },
        });
        expect(mocks.executionSelection).toHaveProperty("secretKey");
        expect(mocks.executionSelection).toHaveProperty("runtimeArtifactExternalId");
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


    it("pins a deployment to the exact registered provider artifact for its immutable version", async () => {
        mocks.selectedRows = [[{ id: "workflow-1" }]];
        mocks.workflowVersionRows = [{
            id: "version-row-7",
            workflowId: "workflow-1",
            versionNumber: 7,
            artifactFormat: "clarity-assembly-v1",
            artifactDigest: `sha256:${"a".repeat(64)}`,
            artifactContent: {
                schemaVersion: 1,
                workflowId: "workflow-1",
                revision: 7,
                nodes: [{ id: "n1", type: "task", config: { value: 1 } }],
                edges: [],
            },
        }];
        mocks.runtimeArtifactRows = [{ id: "runtime-artifact-xiron-7" }];

        await saveDeployWorkflowData("workflow-1", {
            ...deploymentInput,
            workflowVersionNumber: 7,
            runtimeProviderId: "xiron",
        } as any);

        expect(mocks.insertedValues).toMatchObject({
            workflowVersionId: "version-row-7",
            runtimeArtifactId: "runtime-artifact-xiron-7",
        });
    });


    it("rejects a deployment graph that differs from its pinned immutable artifact", async () => {
        mocks.selectedRows = [[{ id: "workflow-1" }]];
        mocks.workflowVersionRows = [{
            id: "version-row-7",
            workflowId: "workflow-1",
            versionNumber: 7,
            artifactFormat: "clarity-assembly-v1",
            artifactDigest: `sha256:${"a".repeat(64)}`,
            artifactContent: {
                schemaVersion: 1,
                workflowId: "workflow-1",
                revision: 7,
                nodes: [{ id: "n1", type: "task", config: { value: 1 } }],
                edges: [],
            },
        }];
        await expect(saveDeployWorkflowData("workflow-1", {
            ...deploymentInput,
            nodes: [{ id: "n1", type: "task", config: { value: 2 } }],
            workflowVersionNumber: 7,
            runtimeProviderId: "xiron",
        } as any)).rejects.toThrow(/does not match/);
        expect(mocks.runtimeArtifactRows).toHaveLength(0);
        expect(mocks.insertedValues).toBeUndefined();
    });

    it("rejects version-pinned deployments without a provider artifact mapping", async () => {
        mocks.selectedRows = [[{ id: "workflow-1" }]];
        mocks.workflowVersionRows = [{
            id: "version-row-7",
            workflowId: "workflow-1",
            versionNumber: 7,
            artifactFormat: "clarity-assembly-v1",
            artifactDigest: `sha256:${"a".repeat(64)}`,
            artifactContent: {
                schemaVersion: 1,
                workflowId: "workflow-1",
                revision: 7,
                nodes: [{ id: "n1", type: "task", config: { value: 1 } }],
                edges: [],
            },
        }];
        mocks.runtimeArtifactRows = [undefined];

        await expect(saveDeployWorkflowData("workflow-1", {
            ...deploymentInput,
            workflowVersionNumber: 7,
            runtimeProviderId: "xiron",
        } as any)).rejects.toThrow(/no registered artifact/);
        expect(mocks.insertedValues).toBeUndefined();
    });

    it("rejects incomplete deployment version pin input", async () => {
        mocks.selectedRows = [[{ id: "workflow-1" }]];
        await expect(saveDeployWorkflowData("workflow-1", {
            ...deploymentInput,
            workflowVersionNumber: 7,
        } as any)).rejects.toThrow(/both required/);
        expect(mocks.insertedValues).toBeUndefined();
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
        mocks.executionJoins = [];
    });

    it("loads only the persisted execution contract", async () => {
        const record = {
            id: "deployment-1",
            workflowId: "workflow-1",
            workflowVersionId: null,
            runtimeArtifactId: null,
            isActive: true,
            runtimeProviderId: null,
            runtimeArtifactExternalId: null,
            runtimeArtifactRevision: null,
            runtimeArtifactDigest: null,
            runtimeArtifactMetadata: null,
            userId: "user-1",
            private: true,
            secretKey: "ciphertext",
            nodes: [],
            edges: [],
        };
        mocks.executionRows = [[record]];

        await expect(getDeploymentById("deployment-1")).resolves.toEqual({
            ...record,
            runtimeArtifact: null,
        });
        expect(mocks.executionSelection).toEqual({
            id: expect.anything(),
            nodes: expect.anything(),
            edges: expect.anything(),
            userId: expect.anything(),
            secretKey: expect.anything(),
            private: expect.anything(),
            workflowId: expect.anything(),
            workflowVersionId: expect.anything(),
            runtimeArtifactId: expect.anything(),
            runtimeProviderId: expect.anything(),
            runtimeArtifactExternalId: expect.anything(),
            runtimeArtifactRevision: expect.anything(),
            runtimeArtifactDigest: expect.anything(),
            runtimeArtifactMetadata: expect.anything(),
            isActive: expect.anything(),
        });
        expect(mocks.executionSelection).not.toHaveProperty("name");
        expect(mocks.executionSelection).not.toHaveProperty("createdAt");
        expect(mocks.executionSelection).not.toHaveProperty("updatedAt");
        expect(mocks.executionJoins).toHaveLength(2);
        expect(mocks.executionJoins[0]?.condition).toBeDefined();
        expect(mocks.executionJoins[1]?.condition).toBeDefined();
    });

    it("returns null when no active owned deployment matches", async () => {
        mocks.executionRows = [[]];
        await expect(getDeploymentById("missing")).resolves.toBeNull();
    });
});
