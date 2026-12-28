import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    workflowRows: [] as Array<unknown>,
    versionRows: [] as Array<unknown>,
    updatedRows: [] as Array<unknown>,
    updateValues: undefined as unknown,
    updateCondition: undefined as unknown,
}));

vi.mock("../client.js", () => ({
    db: {
        transaction: (callback: (tx: unknown) => unknown) => mocks.transaction(callback),
    },
}));

import { persistWorkflowVersionArtifact } from "./workflow.repository.js";

const artifact = {
    workflowId: "workflow-1",
    userId: "user-1",
    versionNumber: 3,
    format: "clarity-assembly-v1",
    digest: `sha256:${"a".repeat(64)}`,
    content: {
        schemaVersion: 1,
        workflowId: "workflow-1",
        revision: 3,
        nodes: [{ id: "node-1", type: "trigger", config: {} }],
        edges: [],
    },
};

function setupTransaction() {
    const tx = {
        query: {
            workflows: { findFirst: vi.fn(async () => mocks.workflowRows.shift() ?? null) },
            workflowVersions: { findFirst: vi.fn(async () => mocks.versionRows.shift() ?? null) },
        },
        update: vi.fn(() => ({
            set: vi.fn((values: unknown) => {
                mocks.updateValues = values;
                return {
                    where: vi.fn((condition: unknown) => {
                        mocks.updateCondition = condition;
                        return { returning: vi.fn(async () => mocks.updatedRows) };
                    }),
                };
            }),
        })),
    };
    mocks.transaction.mockImplementation((callback) => callback(tx));
    return tx;
}

describe("workflow version canonical artifact persistence", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.workflowRows = [{ id: "workflow-1" }];
        mocks.versionRows = [{
            id: "version-row-1",
            workflowId: "workflow-1",
            versionNumber: 3,
            artifactFormat: null,
            artifactDigest: null,
            artifactContent: null,
        }];
        mocks.updateValues = undefined;
        mocks.updateCondition = undefined;
        mocks.updatedRows = [{
            id: "version-row-1",
            ...artifact,
            artifactFormat: artifact.format,
            artifactDigest: artifact.digest,
            artifactContent: artifact.content,
        }];
        setupTransaction();
    });

    it("writes the complete artifact bundle once against the authorized source version", async () => {
        const result = await persistWorkflowVersionArtifact(artifact);
        expect(result).toMatchObject({
            id: "version-row-1",
            workflowId: "workflow-1",
            versionNumber: 3,
            artifactFormat: artifact.format,
            artifactDigest: artifact.digest,
            artifactContent: artifact.content,
        });
        expect(mocks.updateValues).toEqual({
            artifactFormat: artifact.format,
            artifactDigest: artifact.digest,
            artifactContent: artifact.content,
        });
        expect(mocks.updateCondition).toBeDefined();
    });

    it("returns an existing identical artifact without attempting an update", async () => {
        mocks.versionRows = [{
            id: "version-row-1",
            workflowId: "workflow-1",
            versionNumber: 3,
            artifactFormat: artifact.format,
            artifactDigest: artifact.digest,
            artifactContent: artifact.content,
        }];
        const result = await persistWorkflowVersionArtifact(artifact);
        expect(result.artifactDigest).toBe(artifact.digest);
        expect(mocks.updateValues).toBeUndefined();
    });

    it("accepts a concurrent identical writer after losing the conditional update", async () => {
        mocks.updatedRows = [];
        mocks.versionRows = [
            { id: "version-row-1", workflowId: "workflow-1", versionNumber: 3, artifactFormat: null, artifactDigest: null, artifactContent: null },
            {
                id: "version-row-1",
                workflowId: "workflow-1",
                versionNumber: 3,
                artifactFormat: artifact.format,
                artifactDigest: artifact.digest,
                artifactContent: artifact.content,
            },
        ];
        const result = await persistWorkflowVersionArtifact(artifact);
        expect(result.artifactDigest).toBe(artifact.digest);
        expect(mocks.updateValues).toMatchObject({ artifactDigest: artifact.digest });
    });

    it("rejects replacement of a version's canonical artifact", async () => {
        mocks.versionRows = [{
            id: "version-row-1",
            workflowId: "workflow-1",
            versionNumber: 3,
            artifactFormat: artifact.format,
            artifactDigest: `sha256:${"b".repeat(64)}`,
            artifactContent: artifact.content,
        }];
        await expect(persistWorkflowVersionArtifact(artifact))
            .rejects.toThrow("different immutable artifact");
        expect(mocks.updateValues).toBeUndefined();
    });

    it("rejects unauthorized workflows and mismatched artifact revisions", async () => {
        mocks.workflowRows = [];
        await expect(persistWorkflowVersionArtifact(artifact))
            .rejects.toThrow("Workflow not found or unauthorized");

        mocks.workflowRows = [{ id: "workflow-1" }];
        mocks.versionRows = [{ id: "version-row-1", workflowId: "workflow-1", versionNumber: 4, artifactDigest: null }];
        await expect(persistWorkflowVersionArtifact(artifact))
            .rejects.toThrow("Workflow version not found or does not match the requested workflow revision");
    });

    it("rejects malformed digests before opening a transaction", async () => {
        await expect(persistWorkflowVersionArtifact({ ...artifact, digest: "sha256:invalid" }))
            .rejects.toThrow("Invalid workflow artifact identity, format, or SHA-256 digest");
        expect(mocks.transaction).not.toHaveBeenCalled();
    });
});
