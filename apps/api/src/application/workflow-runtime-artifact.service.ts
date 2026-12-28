import { failure, success } from "@repo/application/api";
import type { Result, RuntimeArtifactReference } from "@repo/application/api";
import {
    getAuthorizedWorkflowVersion,
    persistWorkflowRuntimeArtifact,
} from "@neuron/db";

/**
 * Records the trusted runtime adapter's registration result against the
 * canonical artifact already persisted for an owner-authorized workflow version.
 * The provider's identifiers remain separate from Clarity's canonical digest.
 */
export async function persistRegisteredWorkflowRuntimeArtifact(input: {
    workflowId: string;
    userId: string;
    versionNumber: number;
    providerArtifactFormat: string;
    reference: RuntimeArtifactReference;
}): Promise<Result<Awaited<ReturnType<typeof persistWorkflowRuntimeArtifact>>>> {
    if (typeof input.reference.provider !== "string" || !input.reference.provider.trim() ||
        typeof input.reference.artifactId !== "string" || !input.reference.artifactId.trim() ||
        typeof input.reference.revision !== "string" || !input.reference.revision.trim() ||
        typeof input.providerArtifactFormat !== "string" || !input.providerArtifactFormat.trim()) {
        return failure({
            code: "WORKFLOW_RUNTIME_ARTIFACT_REFERENCE_INVALID",
            message: "Provider, artifact format, artifact ID, and revision are required.",
            retryable: false,
        });
    }

    const version = await getAuthorizedWorkflowVersion({
        workflowId: input.workflowId,
        userId: input.userId,
        versionNumber: input.versionNumber,
    });
    if (!version) {
        return failure({
            code: "WORKFLOW_VERSION_NOT_FOUND",
            message: "Workflow version not found or unauthorized.",
            retryable: false,
        });
    }
    if (version.artifactFormat !== "clarity-assembly-v1" || !version.artifactDigest) {
        return failure({
            code: "WORKFLOW_CANONICAL_ARTIFACT_REQUIRED",
            message: "Compile and persist the canonical workflow artifact before registering it with a runtime provider.",
            retryable: false,
        });
    }

    try {
        const mapping = await persistWorkflowRuntimeArtifact({
            workflowId: input.workflowId,
            userId: input.userId,
            versionNumber: input.versionNumber,
            providerId: input.reference.provider,
            canonicalDigest: version.artifactDigest,
            artifactFormat: input.providerArtifactFormat,
            artifactId: input.reference.artifactId,
            artifactRevision: input.reference.revision,
            artifactDigest: input.reference.digest ?? null,
            metadata: input.reference.metadata ? { ...input.reference.metadata } : null,
        });
        return success(mapping);
    } catch (error) {
        return failure({
            code: "WORKFLOW_RUNTIME_ARTIFACT_PERSISTENCE_FAILED",
            message: error instanceof Error ? error.message : "Unable to persist the provider artifact mapping.",
            retryable: false,
        });
    }
}
