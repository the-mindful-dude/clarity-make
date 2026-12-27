import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    workflowRows: [] as Array<unknown>,
    versionRows: [] as Array<unknown>,
    mappingRows: [] as Array<unknown>,
    insertedRows: [] as Array<unknown>,
    insertValues: undefined as unknown,
}));

vi.mock("../client.js", () => ({
    db: { transaction: (callback: (tx: unknown) => unknown) => mocks.transaction(callback) },
}));

import { persistWorkflowRuntimeArtifact } from "./workflow.repository.js";

const input = {
    workflowId: "workflow-1",
    userId: "user-1",
    versionNumber: 4,
    providerId: "xiron",
    canonicalDigest: `sha256:${"a".repeat(64)}`,
    artifactFormat: "xiron-assembly",
    artifactId: "remote-assembly-4",
    artifactRevision: "4",
    artifactDigest: "provider-sha256-value",
    metadata: { registrationStatus: "registered" },
};
const canonicalVersion = {
    id: "version-row-4",
    workflowId: "workflow-1",
    versionNumber: 4,
    artifactFormat: "clarity-assembly-v1",
    artifactDigest: input.canonicalDigest,
    artifactContent: { workflowId: "workflow-1", revision: 4 },
};

function setupTransaction() {
    const tx = {
        query: {
            workflows: { findFirst: vi.fn(async () => mocks.workflowRows.shift() ?? null) },
            workflowVersions: { findFirst: vi.fn(async () => mocks.versionRows.shift() ?? null) },
            workflowRuntimeArtifacts: { findFirst: vi.fn(async () => mocks.mappingRows.shift() ?? null) },
        },
        insert: vi.fn(() => ({
            values: vi.fn((values: unknown) => {
                mocks.insertValues = values;
                return {
                    onConflictDoNothing: vi.fn(() => ({
                        returning: vi.fn(async () => mocks.insertedRows),
                    })),
                };
            }),
        })),
    };
    mocks.transaction.mockImplementation((callback) => callback(tx));
    return tx;
}

describe("provider-scoped workflow artifact persistence", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.workflowRows = [{ id: input.workflowId }];
        mocks.versionRows = [{ ...canonicalVersion }];
        mocks.mappingRows = [];
        mocks.insertedRows = [{ id: "provider-map-1", ...input, workflowVersionId: canonicalVersion.id }];
        mocks.insertValues = undefined;
        setupTransaction();
    });

    it("stores provider compilation identity separately from the canonical digest", async () => {
        const result = await persistWorkflowRuntimeArtifact(input);
        expect(result).toMatchObject({
            providerId: "xiron",
            canonicalDigest: input.canonicalDigest,
            artifactFormat: "xiron-assembly",
            artifactId: "remote-assembly-4",
            artifactRevision: "4",
            artifactDigest: "provider-sha256-value",
        });
        expect(mocks.insertValues).toMatchObject({
            workflowVersionId: canonicalVersion.id,
            canonicalDigest: input.canonicalDigest,
            providerId: "xiron",
        });
    });

    it("rejects unauthorized workflows and provider mappings without canonical artifacts", async () => {
        mocks.workflowRows = [];
        await expect(persistWorkflowRuntimeArtifact(input))
            .rejects.toThrow("Workflow not found or unauthorized");

        mocks.workflowRows = [{ id: input.workflowId }];
        mocks.versionRows = [{ ...canonicalVersion, artifactDigest: null }];
        await expect(persistWorkflowRuntimeArtifact(input))
            .rejects.toThrow("does not reference the persisted canonical workflow artifact");
        expect(mocks.insertValues).toBeUndefined();
    });

    it("returns an existing identical provider mapping without inserting again", async () => {
        mocks.mappingRows = [{
            id: "provider-map-1",
            workflowVersionId: canonicalVersion.id,
            providerId: input.providerId,
            canonicalDigest: input.canonicalDigest,
            artifactFormat: input.artifactFormat,
            artifactId: input.artifactId,
            artifactRevision: input.artifactRevision,
            artifactDigest: input.artifactDigest,
            metadata: input.metadata,
        }];
        const result = await persistWorkflowRuntimeArtifact(input);
        expect(result.id).toBe("provider-map-1");
        expect(mocks.insertValues).toBeUndefined();
    });

    it("accepts a concurrent identical registration after the unique-key conflict", async () => {
        mocks.insertedRows = [];
        mocks.mappingRows = [
            null,
            {
                id: "provider-map-1",
                workflowVersionId: canonicalVersion.id,
                providerId: input.providerId,
                canonicalDigest: input.canonicalDigest,
                artifactFormat: input.artifactFormat,
                artifactId: input.artifactId,
                artifactRevision: input.artifactRevision,
                artifactDigest: input.artifactDigest,
                metadata: input.metadata,
            },
        ];
        const result = await persistWorkflowRuntimeArtifact(input);
        expect(result.id).toBe("provider-map-1");
        expect(mocks.insertValues).toMatchObject({ providerId: input.providerId });
    });

    it("rejects provider identity replacement for the same source artifact", async () => {
        mocks.mappingRows = [{
            id: "provider-map-1",
            workflowVersionId: canonicalVersion.id,
            providerId: input.providerId,
            canonicalDigest: input.canonicalDigest,
            artifactFormat: input.artifactFormat,
            artifactId: "different-remote-id",
            artifactRevision: input.artifactRevision,
            artifactDigest: input.artifactDigest,
            metadata: input.metadata,
        }];
        await expect(persistWorkflowRuntimeArtifact(input))
            .rejects.toThrow("immutable and already has a different identity");
        expect(mocks.insertValues).toBeUndefined();
    });

    it("rejects malformed source digests before opening a transaction", async () => {
        await expect(persistWorkflowRuntimeArtifact({ ...input, canonicalDigest: "sha256:bad" }))
            .rejects.toThrow("Invalid provider artifact identity or canonical digest");
        expect(mocks.transaction).not.toHaveBeenCalled();
    });
});
