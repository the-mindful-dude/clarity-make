import { compileAssembly, failure, success } from "@repo/application/api";
import type { ImmutableAssembly, Result } from "@repo/application/api";
import {
    getAuthorizedWorkflowVersion,
    persistWorkflowVersionArtifact,
} from "@neuron/db";

function collection(value: unknown): unknown[] {
    if (Array.isArray(value)) return value;
    if (value && typeof value === "object") return Object.values(value);
    return [];
}

/**
 * Compiles only a persisted version owned by the caller, then attaches the
 * canonical artifact to that exact version. Editor state is never accepted
 * directly by this application boundary.
 */
export async function compileAndPersistWorkflowVersion(input: {
    workflowId: string;
    userId: string;
    versionNumber: number;
}): Promise<Result<ImmutableAssembly>> {
    const version = await getAuthorizedWorkflowVersion(input);
    if (!version) {
        return failure({
            code: "WORKFLOW_VERSION_NOT_FOUND",
            message: "Workflow version not found or unauthorized.",
            retryable: false,
        });
    }

    const nodes = collection(version.nodes).map((value) => {
        const node = value as Record<string, unknown>;
        return {
            id: node.id as string,
            type: node.type as string,
            config: (node.config ?? {}) as Readonly<Record<string, unknown>>,
        };
    });
    const edges = collection(version.edges).map((value) => {
        const edge = value as Record<string, unknown>;
        return {
            id: edge.id as string,
            source: edge.source as string,
            target: edge.target as string,
            sourceHandle: edge.sourceHandle as string | null | undefined,
            targetHandle: edge.targetHandle as string | null | undefined,
            config: (edge.config ?? {}) as Readonly<Record<string, unknown>>,
        };
    });

    const compiled = compileAssembly({
        workflowId: input.workflowId,
        revision: input.versionNumber,
        nodes,
        edges,
    });
    if (!compiled.ok) return compiled;

    try {
        await persistWorkflowVersionArtifact({
            workflowId: input.workflowId,
            userId: input.userId,
            versionNumber: input.versionNumber,
            format: compiled.value.format,
            digest: compiled.value.digest,
            content: compiled.value.content,
        });
        return success(compiled.value);
    } catch (error) {
        return failure({
            code: "WORKFLOW_ARTIFACT_PERSISTENCE_FAILED",
            message: error instanceof Error ? error.message : "Unable to persist the compiled workflow artifact.",
            retryable: false,
        });
    }
}
