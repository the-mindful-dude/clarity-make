import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getAuthorizedWorkflowVersion: vi.fn(),
    persistWorkflowRuntimeArtifact: vi.fn(),
}));

vi.mock("@neuron/db", () => ({
    getAuthorizedWorkflowVersion: mocks.getAuthorizedWorkflowVersion,
    persistWorkflowRuntimeArtifact: mocks.persistWorkflowRuntimeArtifact,
}));

import { persistRegisteredWorkflowRuntimeArtifact } from "../src/application/workflow-runtime-artifact.service.js";

describe("persistRegisteredWorkflowRuntimeArtifact", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getAuthorizedWorkflowVersion.mockResolvedValue({
            artifactFormat: "clarity-assembly-v1",
            artifactDigest: `sha256:${"a".repeat(64)}`,
        });
        mocks.persistWorkflowRuntimeArtifact.mockResolvedValue({ id: "mapping-1" });
    });

    it("persists trusted provider identifiers while retaining the canonical source digest", async () => {
        const result = await persistRegisteredWorkflowRuntimeArtifact({
            workflowId: "workflow-1",
            userId: "user-1",
            versionNumber: 4,
            providerArtifactFormat: "xiron-assembly",
            reference: {
                provider: "xiron",
                artifactId: "remote-assembly-4",
                revision: "4",
                digest: "xiron-hash",
                metadata: { registrationStatus: "registered" },
            },
        });
        expect(result).toMatchObject({ ok: true, value: { id: "mapping-1" } });
        expect(mocks.persistWorkflowRuntimeArtifact).toHaveBeenCalledWith(expect.objectContaining({
            providerId: "xiron",
            canonicalDigest: `sha256:${"a".repeat(64)}`,
            artifactFormat: "xiron-assembly",
            artifactId: "remote-assembly-4",
            artifactDigest: "xiron-hash",
        }));
    });

    it("rejects unauthorized versions and refuses registration before canonical compilation", async () => {
        mocks.getAuthorizedWorkflowVersion.mockResolvedValue(null);
        const missing = await persistRegisteredWorkflowRuntimeArtifact({
            workflowId: "workflow-1", userId: "user-1", versionNumber: 4,
            providerArtifactFormat: "xiron-assembly",
            reference: { provider: "xiron", artifactId: "a", revision: "4" },
        });
        expect(missing).toMatchObject({ ok: false, error: { code: "WORKFLOW_VERSION_NOT_FOUND" } });

        mocks.getAuthorizedWorkflowVersion.mockResolvedValue({
            artifactFormat: null, artifactDigest: null,
        });
        const uncompiled = await persistRegisteredWorkflowRuntimeArtifact({
            workflowId: "workflow-1", userId: "user-1", versionNumber: 4,
            providerArtifactFormat: "xiron-assembly",
            reference: { provider: "xiron", artifactId: "a", revision: "4" },
        });
        expect(uncompiled).toMatchObject({ ok: false, error: { code: "WORKFLOW_CANONICAL_ARTIFACT_REQUIRED" } });
        expect(mocks.persistWorkflowRuntimeArtifact).not.toHaveBeenCalled();
    });

    it("rejects incomplete provider references before database writes", async () => {
        const result = await persistRegisteredWorkflowRuntimeArtifact({
            workflowId: "workflow-1", userId: "user-1", versionNumber: 4,
            providerArtifactFormat: "",
            reference: { provider: "xiron", artifactId: "", revision: "4" },
        });
        expect(result).toMatchObject({
            ok: false,
            error: { code: "WORKFLOW_RUNTIME_ARTIFACT_REFERENCE_INVALID" },
        });
        expect(mocks.getAuthorizedWorkflowVersion).not.toHaveBeenCalled();
    });

    it("preserves persistence failures as structured application errors", async () => {
        mocks.persistWorkflowRuntimeArtifact.mockRejectedValue(new Error("provider mapping conflict"));
        const result = await persistRegisteredWorkflowRuntimeArtifact({
            workflowId: "workflow-1", userId: "user-1", versionNumber: 4,
            providerArtifactFormat: "xiron-assembly",
            reference: { provider: "xiron", artifactId: "a", revision: "4" },
        });
        expect(result).toMatchObject({
            ok: false,
            error: { code: "WORKFLOW_RUNTIME_ARTIFACT_PERSISTENCE_FAILED", message: "provider mapping conflict" },
        });
    });
});
