import {DeployedWorkflow, DeploymentExecutionRecord, NewDeployedWorkflow} from "../types/index.js";
import {db} from "../client.js";
import {deployedWorkflows, workflows, workflowVersions, workflowRuntimeArtifacts} from "../schemas/index.js";
import {and, desc, eq, sql} from "drizzle-orm";


function deploymentWorkflowOwnerMatches(userId: string) {
    return sql`exists (
        select 1 from ${workflows}
        where ${workflows.id} = ${deployedWorkflows.workflowId}
          and ${workflows.userId} = ${userId}
    )`;
}

const deploymentMetadataColumns = {
    id: deployedWorkflows.id,
    workflowId: deployedWorkflows.workflowId,
    name: deployedWorkflows.name,
    private: deployedWorkflows.private,
    isActive: deployedWorkflows.isActive,
    createdAt: deployedWorkflows.createdAt,
    updatedAt: deployedWorkflows.updatedAt,
};

export class DeploymentRuntimePinError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "DeploymentRuntimePinError";
    }
}

export class DeploymentOwnershipError extends Error {
    constructor() {
        super("Workflow not found or unauthorized");
        this.name = "DeploymentOwnershipError";
    }
}

export async function getDeploymentById(id: string): Promise<DeploymentExecutionRecord | null> {

    const [deployment] = await db
        .select({
            id: deployedWorkflows.id,
            nodes: deployedWorkflows.nodes,
            edges: deployedWorkflows.edges,
            userId: deployedWorkflows.userId,
            secretKey: deployedWorkflows.secretKey,
            private: deployedWorkflows.private,
            isActive: deployedWorkflows.isActive,
            workflowId: deployedWorkflows.workflowId,
            workflowVersionId: deployedWorkflows.workflowVersionId,
            runtimeArtifactId: deployedWorkflows.runtimeArtifactId,
            runtimeProviderId: workflowRuntimeArtifacts.providerId,
            runtimeArtifactExternalId: workflowRuntimeArtifacts.artifactId,
            runtimeArtifactRevision: workflowRuntimeArtifacts.artifactRevision,
            runtimeArtifactDigest: workflowRuntimeArtifacts.artifactDigest,
            runtimeArtifactMetadata: workflowRuntimeArtifacts.metadata,
        })
        .from(deployedWorkflows)
        // Expose a mapping only when it belongs to the exact pinned version and digest.
        .leftJoin(workflowVersions, and(
            eq(deployedWorkflows.workflowVersionId, workflowVersions.id),
            eq(workflowVersions.workflowId, deployedWorkflows.workflowId),
            eq(workflowVersions.artifactFormat, "clarity-assembly-v1"),
        ))
        .leftJoin(workflowRuntimeArtifacts, and(
            eq(deployedWorkflows.runtimeArtifactId, workflowRuntimeArtifacts.id),
            eq(workflowRuntimeArtifacts.workflowVersionId, deployedWorkflows.workflowVersionId),
            eq(workflowRuntimeArtifacts.canonicalDigest, workflowVersions.artifactDigest),
        ))
        .where(
            and(
                eq(deployedWorkflows.id, id),
                eq(deployedWorkflows.isActive, true),
                sql`exists (
                    select 1 from ${workflows}
                    where ${workflows.id} = ${deployedWorkflows.workflowId}
                      and ${workflows.userId} = ${deployedWorkflows.userId}
                )`
            )
        )
        .limit(1);

    if (!deployment) return null;
    return {
        ...deployment,
        runtimeArtifact: deployment.runtimeProviderId && deployment.runtimeArtifactExternalId && deployment.runtimeArtifactRevision
            ? {
                provider: deployment.runtimeProviderId,
                artifactId: deployment.runtimeArtifactExternalId,
                revision: deployment.runtimeArtifactRevision,
                ...(deployment.runtimeArtifactDigest ? { digest: deployment.runtimeArtifactDigest } : {}),
                ...(deployment.runtimeArtifactMetadata && typeof deployment.runtimeArtifactMetadata === "object"
                    ? { metadata: deployment.runtimeArtifactMetadata as Readonly<Record<string, unknown>> }
                    : {}),
            }
            : null,
    };
}


function stableJson(value: unknown): string {
    if (value === null || typeof value !== "object") {
        const encoded = JSON.stringify(value);
        if (encoded === undefined) throw new TypeError("Deployment graph contains a non-JSON value");
        return encoded;
    }
    if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
}

function deploymentGraphMatchesArtifact(
    nodes: unknown,
    edges: unknown,
    artifactContent: unknown,
): boolean {
    if (!Array.isArray(nodes) || !Array.isArray(edges) || !artifactContent || typeof artifactContent !== "object") return false;
    const content = artifactContent as { nodes?: unknown; edges?: unknown };
    if (!Array.isArray(content.nodes) || !Array.isArray(content.edges)) return false;
    const normalizeNodes = (items: unknown[]) => items.map((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new TypeError("Invalid graph node");
        const node = item as Record<string, unknown>;
        if (typeof node.id !== "string" || typeof node.type !== "string") throw new TypeError("Invalid graph node identity");
        return { id: node.id, type: node.type, config: node.config ?? {} };
    }).sort((a, b) => a.id.localeCompare(b.id));
    const normalizeEdges = (items: unknown[]) => items.map((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new TypeError("Invalid graph edge");
        const edge = item as Record<string, unknown>;
        if (typeof edge.id !== "string" || typeof edge.source !== "string" || typeof edge.target !== "string") {
            throw new TypeError("Invalid graph edge identity");
        }
        return {
            id: edge.id, source: edge.source, target: edge.target,
            sourceHandle: edge.sourceHandle ?? null,
            targetHandle: edge.targetHandle ?? null,
            config: edge.config ?? {},
        };
    }).sort((a, b) => a.id.localeCompare(b.id));
    try {
        return stableJson(normalizeNodes(nodes)) === stableJson(normalizeNodes(content.nodes)) &&
            stableJson(normalizeEdges(edges)) === stableJson(normalizeEdges(content.edges));
    } catch {
        return false;
    }
}

export interface SaveDeployWorkflowDataInput extends NewDeployedWorkflow {
    workflowVersionNumber?: number;
    runtimeProviderId?: string;
}

export async function saveDeployWorkflowData(workflowId: string, data: SaveDeployWorkflowDataInput) {
    return db.transaction(async (tx) => {
        const [workflow] = await tx
            .select({ id: workflows.id })
            .from(workflows)
            .where(and(
                eq(workflows.id, workflowId),
                eq(workflows.userId, data.userId),
            ))
            .limit(1);

        if (!workflow) {
            throw new DeploymentOwnershipError();
        }

        const hasVersionPin = data.workflowVersionNumber !== undefined || data.runtimeProviderId !== undefined;
        let workflowVersionId: string | null = null;
        let runtimeArtifactId: string | null = null;
        if (hasVersionPin) {
            if (!Number.isSafeInteger(data.workflowVersionNumber) || (data.workflowVersionNumber ?? 0) < 1 ||
                typeof data.runtimeProviderId !== "string" || !data.runtimeProviderId.trim()) {
                throw new DeploymentRuntimePinError("A valid workflow version number and runtime provider are both required");
            }
            const version = await tx.query.workflowVersions.findFirst({
                where: and(
                    eq(workflowVersions.workflowId, workflowId),
                    eq(workflowVersions.versionNumber, data.workflowVersionNumber!),
                ),
            });
            if (!version || version.artifactFormat !== "clarity-assembly-v1" ||
                typeof version.artifactDigest !== "string" || !version.artifactDigest) {
                throw new DeploymentRuntimePinError("The requested workflow version has no persisted canonical Assembly artifact");
            }
            if (!deploymentGraphMatchesArtifact(data.nodes, data.edges, version.artifactContent)) {
                throw new DeploymentRuntimePinError("Deployment graph does not match the selected immutable workflow version");
            }
            const runtimeArtifact = await tx.query.workflowRuntimeArtifacts.findFirst({
                where: and(
                    eq(workflowRuntimeArtifacts.workflowVersionId, version.id),
                    eq(workflowRuntimeArtifacts.providerId, data.runtimeProviderId.trim()),
                    eq(workflowRuntimeArtifacts.canonicalDigest, version.artifactDigest),
                ),
            });
            if (!runtimeArtifact) {
                throw new DeploymentRuntimePinError("The requested workflow version has no registered artifact for this runtime provider");
            }
            workflowVersionId = version.id;
            runtimeArtifactId = runtimeArtifact.id;
        }

        const [newDeployment] = await tx
            .insert(deployedWorkflows)
            .values({
                id: data.id,
                workflowId,
                workflowVersionId,
                runtimeArtifactId,
                userId: data.userId,
                name: data.name,
                nodes: data.nodes,
                edges: data.edges,
                secretKey: data.secretKey,
                private: data.private,
                isActive: data.isActive,
                createdAt: new Date(),
                updatedAt: new Date(),
            })
            .returning(deploymentMetadataColumns);

        return newDeployment;
    });
}


export async function getDeploymentsByUserId(userId: string) {
    return db.query.deployedWorkflows.findMany({
        columns: {
            id: true,
            workflowId: true,
            name: true,
            private: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
        },
        where: and(eq(deployedWorkflows.userId, userId), deploymentWorkflowOwnerMatches(userId)),
        orderBy: (d: any, { desc }: {desc: any}) => [desc(d.createdAt)]
    })
}

/**
 * Get single deployment by workflowId
 */
export async function getDeploymentByWorkflowId(workflowId: string, userId: string) {
    const [deployment] = await db
        .select(deploymentMetadataColumns)
        .from(deployedWorkflows)
        .where(and(
            eq(deployedWorkflows.workflowId, workflowId),
            eq(deployedWorkflows.userId, userId),
            deploymentWorkflowOwnerMatches(userId),
        ))
        .limit(1);

    return deployment ?? null;
}

/**
 * Get all deployments by workflowId
 */
export async function getALLDeploymentByWorkflowId(workflowId: string, userId: string) {
    return db
        .select(deploymentMetadataColumns)
        .from(deployedWorkflows)
        .where(and(
            eq(deployedWorkflows.workflowId, workflowId),
            eq(deployedWorkflows.userId, userId),
            deploymentWorkflowOwnerMatches(userId),
        ))
        .orderBy(desc(deployedWorkflows.createdAt));
}


export async function deleteDeploymentByWorkflowId(workflowId: string, userId: string) {
    const result = await db
        .delete(deployedWorkflows)
        .where(
            and(
                eq(deployedWorkflows.workflowId, workflowId),
                eq(deployedWorkflows.userId, userId),
                deploymentWorkflowOwnerMatches(userId),
            )
        )
        .returning(deploymentMetadataColumns);

    return result[0] ?? null
}

/**
 * Deactivate deployment (set active = false)
 */
export async function deactivateDeployment(workflowId: string, userId: string) {
    const [updated] = await db
        .update(deployedWorkflows)
        .set({
            isActive: false,
            updatedAt: new Date()
        })
        .where(
            and(
                eq(deployedWorkflows.workflowId, workflowId),
                eq(deployedWorkflows.userId, userId),
                deploymentWorkflowOwnerMatches(userId),
            )
        )
        .returning(deploymentMetadataColumns)

    return updated ?? null
}

/**
 * Activate deployment (optional but useful)
 */
export async function activateDeployment(workflowId: string, userId: string) {
    const [updated] = await db
        .update(deployedWorkflows)
        .set({
            isActive: true,
            updatedAt: new Date()
        })
        .where(
            and(
                eq(deployedWorkflows.workflowId, workflowId),
                eq(deployedWorkflows.userId, userId),
                deploymentWorkflowOwnerMatches(userId),
            )
        )
        .returning(deploymentMetadataColumns)

    return updated ?? null
}