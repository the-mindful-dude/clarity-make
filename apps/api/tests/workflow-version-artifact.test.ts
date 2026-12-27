import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getAuthorizedWorkflowVersion: vi.fn(),
    persistWorkflowVersionArtifact: vi.fn(),
}));

vi.mock("@neuron/db", () => ({
    getAuthorizedWorkflowVersion: mocks.getAuthorizedWorkflowVersion,
    persistWorkflowVersionArtifact: mocks.persistWorkflowVersionArtifact,
}));

import { compileAndPersistWorkflowVersion } from "../src/application/workflow-version-artifact.service.js";

describe("compileAndPersistWorkflowVersion", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.persistWorkflowVersionArtifact.mockResolvedValue({});
    });

    it("compiles only the authorized persisted version and stores its canonical digest", async () => {
        mocks.getAuthorizedWorkflowVersion.mockResolvedValue({
            workflowId: "workflow-1",
            versionNumber: 7,
            nodes: [
                { id: "node-2", type: "http", config: { url: "https://example.test" } },
                { id: "node-1", type: "trigger", config: {} },
            ],
            edges: [{ id: "edge-1", source: "node-1", target: "node-2" }],
        });

        const result = await compileAndPersistWorkflowVersion({
            workflowId: "workflow-1",
            userId: "user-1",
            versionNumber: 7,
        });

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value.format).toBe("clarity-assembly-v1");
        expect(result.value.revision).toBe("7");
        expect(mocks.getAuthorizedWorkflowVersion).toHaveBeenCalledWith({
            workflowId: "workflow-1",
            userId: "user-1",
            versionNumber: 7,
        });
        expect(mocks.persistWorkflowVersionArtifact).toHaveBeenCalledWith(expect.objectContaining({
            workflowId: "workflow-1",
            userId: "user-1",
            versionNumber: 7,
            format: "clarity-assembly-v1",
            digest: result.value.digest,
        }));
    });

    it("does not compile or persist when the version is missing or unauthorized", async () => {
        mocks.getAuthorizedWorkflowVersion.mockResolvedValue(null);
        const result = await compileAndPersistWorkflowVersion({
            workflowId: "foreign-workflow",
            userId: "user-1",
            versionNumber: 1,
        });
        expect(result).toMatchObject({
            ok: false,
            error: { code: "WORKFLOW_VERSION_NOT_FOUND" },
        });
        expect(mocks.persistWorkflowVersionArtifact).not.toHaveBeenCalled();
    });

    it("does not persist malformed version graphs", async () => {
        mocks.getAuthorizedWorkflowVersion.mockResolvedValue({
            workflowId: "workflow-1",
            versionNumber: 2,
            nodes: [{ id: "node-1", type: "trigger", config: {} }],
            edges: [{ id: "edge-1", source: "node-1", target: "missing-node" }],
        });
        const result = await compileAndPersistWorkflowVersion({
            workflowId: "workflow-1",
            userId: "user-1",
            versionNumber: 2,
        });
        expect(result).toMatchObject({
            ok: false,
            error: { code: "ASSEMBLY_EDGE_ENDPOINT_MISSING" },
        });
        expect(mocks.persistWorkflowVersionArtifact).not.toHaveBeenCalled();
    });

    it("returns a persistence failure without losing its diagnostic", async () => {
        mocks.getAuthorizedWorkflowVersion.mockResolvedValue({
            workflowId: "workflow-1",
            versionNumber: 1,
            nodes: [{ id: "node-1", type: "trigger", config: {} }],
            edges: [],
        });
        mocks.persistWorkflowVersionArtifact.mockRejectedValue(new Error("immutable artifact conflict"));
        const result = await compileAndPersistWorkflowVersion({
            workflowId: "workflow-1",
            userId: "user-1",
            versionNumber: 1,
        });
        expect(result).toMatchObject({
            ok: false,
            error: { code: "WORKFLOW_ARTIFACT_PERSISTENCE_FAILED", message: "immutable artifact conflict" },
        });
    });
});
