import {db} from "../client.js";
import { randomUUID } from "node:crypto";
import {
    NewWorkflow,
    NewWorkflowVersion,
    Workflow,
    WorkflowNode,
    WorkflowEdge,
    WorkflowVersion
} from "../types";
import {and, desc, eq, isNull} from "drizzle-orm";
import {workflowRuntimeArtifacts} from "../schemas/workflowRuntimeArtifactSchema.js";
import {globalVariables, workflowEdges, workflowNodes, workflows, workflowVersions, workflowTemplates, workspaceMemberships, workspaces} from "../schemas";
import {getOrCreatePersonalWorkspace} from "./workspace.repository.js";
import {convertEdgeToDBSchema, convertNodeToDBSchema} from "@neuron/shared";
import {getGlobalVariables} from "./global.variables.repository.js";

export async function createWorkflow(
    data: Omit<NewWorkflow, "workspaceId"> & { workspaceId?: string | null }
): Promise<Workflow> {
    const workspaceId = data.workspaceId ?? (await getOrCreatePersonalWorkspace(data.userId)).id;
    return db.transaction(async (tx) => {
        const membership = await tx.query.workspaceMemberships.findFirst({
            where: and(
                eq(workspaceMemberships.workspaceId, workspaceId),
                eq(workspaceMemberships.userId, data.userId)
            )
        });
        if (!membership || (membership.role !== "admin" && membership.role !== "editor")) {
            throw new Error("Workspace not found or unauthorized");
        }

        const { workspaceId: _requestedWorkspaceId, ...workflowData } = data;
        const [workflow] = await tx.insert(workflows).values({
            ...workflowData,
            workspaceId
        }).returning();
        if (!workflow) throw new Error("Unable to create workflow");
        return workflow;
    });
}

export async function getWorkflowById(workflowId: string, userId: string): Promise<Workflow | null> {
    const workflow = await db.query.workflows.findFirst({
        where: and(eq(workflows.id, workflowId), eq(workflows.userId, userId)),
    });
    return workflow ?? null;
}

export async function getWorkflowsByUser(userId: string): Promise<Workflow[]> {
    return db.query.workflows.findMany({
        where: eq(workflows.userId, userId),
        orderBy: desc(workflows.createdAt),
    }) ?? [];
}

/** Duplicate a workflow and its graph into a new, independently editable project. */
export async function duplicateWorkflow(input: { workflowId: string; userId: string; name?: string }) {
    return db.transaction(async (tx) => {
        const source = await tx.query.workflows.findFirst({
            where: and(eq(workflows.id, input.workflowId), eq(workflows.userId, input.userId)),
        });
        if (!source) throw new Error("Workflow not found or unauthorized");

        const membership = await tx.query.workspaceMemberships.findFirst({
            where: and(
                eq(workspaceMemberships.workspaceId, source.workspaceId),
                eq(workspaceMemberships.userId, input.userId)
            )
        });
        if (!membership || (membership.role !== "admin" && membership.role !== "editor")) {
            throw new Error("Workflow not found or unauthorized");
        }

        const [created] = await tx.insert(workflows).values({
            userId: input.userId,
            workspaceId: source.workspaceId,
            name: input.name?.trim() || `${source.name} (copy)`,
            description: source.description,
            status: "draft",
            isActive: false,
            runs: 0,
        }).returning();
        if (!created) throw new Error("Unable to duplicate workflow");

        const [nodes, edges, variables] = await Promise.all([
            tx.select().from(workflowNodes).where(eq(workflowNodes.workflowId, source.id)),
            tx.select().from(workflowEdges).where(eq(workflowEdges.workflowId, source.id)),
            tx.select().from(globalVariables).where(eq(globalVariables.workflowId, source.id)),
        ]);
        const nodeIdMap = new Map(nodes.map((node) => [node.id, randomUUID()]));
        const remapReferences = (value: unknown): unknown => {
            if (typeof value === "string") return nodeIdMap.get(value) ?? value;
            if (Array.isArray(value)) return value.map(remapReferences);
            if (value && typeof value === "object") {
                return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, remapReferences(nested)]));
            }
            return value;
        };
        if (nodes.length) {
            await tx.insert(workflowNodes).values(nodes.map((node) => ({
                id: nodeIdMap.get(node.id) ?? randomUUID(),
                workflowId: created.id,
                type: node.type,
                positionX: node.positionX,
                positionY: node.positionY,
                config: remapReferences(node.config) as typeof node.config,
            })));
        }
        if (edges.length) {
            await tx.insert(workflowEdges).values(edges.map((edge) => ({
                id: randomUUID(),
                workflowId: created.id,
                source: nodeIdMap.get(edge.source) ?? edge.source,
                target: nodeIdMap.get(edge.target) ?? edge.target,
                sourceHandle: edge.sourceHandle,
                targetHandle: edge.targetHandle,
                config: remapReferences(edge.config) as typeof edge.config,
            })));
        }
        if (variables.length) {
            await tx.insert(globalVariables).values(variables.map((variable) => ({
                workflowId: created.id,
                key: variable.key,
                value: variable.value,
                type: variable.type,
            })));
        }
        return created as Workflow;
    });
}

export async function createWorkflowVersion(data: NewWorkflowVersion): Promise<WorkflowVersion> {
    const [version] = await db.insert(workflowVersions).values(data as any).returning();
    return version as WorkflowVersion;
}

export async function getLatestWorkflowVersion(workflowId: string): Promise<WorkflowVersion | null> {
    const version = await db.query.workflowVersions.findFirst({
        where: eq(workflowVersions.workflowId, workflowId),
        orderBy: desc(workflowVersions.versionNumber),
    });
    return version ?? null;
}

/** Read a persisted workflow version only when the caller owns its workflow. */
export async function getAuthorizedWorkflowVersion(input: {
    workflowId: string;
    userId: string;
    versionNumber: number;
}): Promise<WorkflowVersion | null> {
    const workflow = await db.query.workflows.findFirst({
        columns: { id: true },
        where: and(eq(workflows.id, input.workflowId), eq(workflows.userId, input.userId)),
    });
    if (!workflow) return null;
    return (await db.query.workflowVersions.findFirst({
        where: and(
            eq(workflowVersions.workflowId, input.workflowId),
            eq(workflowVersions.versionNumber, input.versionNumber),
        ),
    })) ?? null;
}

export interface PersistWorkflowVersionArtifactInput {
    workflowId: string;
    userId: string;
    versionNumber: number;
    format: string;
    digest: string;
    content: unknown;
}

/**
 * Attach a compiled canonical artifact to its persisted source version exactly once.
 * Repeated identical writes are idempotent; a different artifact cannot replace it.
 */
export async function persistWorkflowVersionArtifact(input: PersistWorkflowVersionArtifactInput): Promise<WorkflowVersion> {
    if (!input.format.trim() || !/^sha256:[a-f0-9]{64}$/.test(input.digest) ||
        !Number.isSafeInteger(input.versionNumber) || input.versionNumber < 1) {
        throw new Error("Invalid workflow artifact identity, format, or SHA-256 digest");
    }

    return db.transaction(async (tx) => {
        const workflow = await tx.query.workflows.findFirst({
            columns: { id: true },
            where: and(eq(workflows.id, input.workflowId), eq(workflows.userId, input.userId)),
        });
        if (!workflow) throw new Error("Workflow not found or unauthorized");

        const version = await tx.query.workflowVersions.findFirst({
            where: and(
                eq(workflowVersions.workflowId, input.workflowId),
                eq(workflowVersions.versionNumber, input.versionNumber),
            ),
        });
        if (!version || version.workflowId !== input.workflowId ||
            version.versionNumber !== input.versionNumber) {
            throw new Error("Workflow version not found or does not match the requested workflow revision");
        }

        const artifactContent = input.content as {
            schemaVersion?: unknown;
            workflowId?: unknown;
            revision?: unknown;
            nodes?: unknown;
            edges?: unknown;
        } | null;
        const artifactIdentityValid =
            input.format === "clarity-assembly-v1" &&
            artifactContent?.schemaVersion === 1 &&
            artifactContent.workflowId === input.workflowId &&
            artifactContent.revision === input.versionNumber &&
            Array.isArray(artifactContent.nodes) &&
            Array.isArray(artifactContent.edges);
        if (!artifactIdentityValid) {
            throw new Error("Artifact identity or revision does not match the persisted workflow version");
        }

        if (version.artifactDigest !== null) {
            if (version.artifactDigest !== input.digest || version.artifactFormat !== input.format ||
                JSON.stringify(version.artifactContent) !== JSON.stringify(input.content)) {
                throw new Error("Workflow version already has a different immutable artifact");
            }
            return version;
        }

        const [persisted] = await tx.update(workflowVersions)
            .set({
                artifactFormat: input.format,
                artifactDigest: input.digest,
                artifactContent: input.content,
            })
            .where(and(
                eq(workflowVersions.id, version.id),
                isNull(workflowVersions.artifactDigest),
                isNull(workflowVersions.artifactFormat),
                isNull(workflowVersions.artifactContent),
            ))
            .returning();

        if (persisted) return persisted;

        // A concurrent compiler may have won the write. Accept only the same artifact.
        const current = await tx.query.workflowVersions.findFirst({
            where: eq(workflowVersions.id, version.id),
        });
        if (current?.artifactDigest === input.digest && current.artifactFormat === input.format &&
            JSON.stringify(current.artifactContent) === JSON.stringify(input.content)) {
            return current;
        }
        throw new Error("Workflow artifact persistence raced with a conflicting immutable write");
    });
}

export async function getWorkflowGraph({
    workflowId,
    userId,
}: {
    workflowId: string;
    userId: string;
}): Promise<{ nodes: WorkflowNode[]; edges: WorkflowEdge[] }> {
    const workflow = await db.query.workflows.findFirst({
        where: and(eq(workflows.id, workflowId), eq(workflows.userId, userId)),
    });
    if (!workflow) throw new Error("Workflow not found or unauthorized");

    const dbWorkflowNodes = await db.select().from(workflowNodes)
        .where(eq(workflowNodes.workflowId, workflowId));
    const dbWorkflowEdges = await db.select().from(workflowEdges)
        .where(eq(workflowEdges.workflowId, workflowId));

    return { nodes: dbWorkflowNodes, edges: dbWorkflowEdges };
}

export async function deleteWorkflow(workflowId: string, userId: string) {
    return db.delete(workflows).where(
        and(eq(workflows.id, workflowId), eq(workflows.userId, userId))
    );
}

interface SaveWorkflowGraphInput {
    workflowId: string;
    userId: string;
    nodesData: any[];
    edgesData: any[];
}

export async function saveWorkflowGraph({
    workflowId,
    userId,
    nodesData,
    edgesData,
}: SaveWorkflowGraphInput) {
    return db.transaction(async (tx) => {
        const workflow = await tx.query.workflows.findFirst({
            where: and(eq(workflows.id, workflowId), eq(workflows.userId, userId)),
        });
        if (!workflow) throw new Error("Workflow not found or unauthorized");

        await tx.delete(workflowNodes).where(eq(workflowNodes.workflowId, workflowId));
        await tx.delete(workflowEdges).where(eq(workflowEdges.workflowId, workflowId));

        if (nodesData.length > 0) {
            await tx.insert(workflowNodes).values(nodesData.map((node) => ({
                ...convertNodeToDBSchema(node),
                workflowId,
            })));
        }

        if (edgesData.length > 0) {
            await tx.insert(workflowEdges).values(edgesData.map((edge) => ({
                ...convertEdgeToDBSchema(edge),
                workflowId,
            })));
        }

        return { nodes: nodesData, edges: edgesData };
    });
}

import type {GraphNodeV1} from "@neuron/shared/client";

interface AddNodeInput {
    workflowId: string;
    userId: string;
    node: {
        id: string;
        type: string;
        position: { x: number; y: number };
        config: GraphNodeV1["config"];
    };
}

export async function addNodeToWorkflow({workflowId, userId, node}: AddNodeInput) {
    return db.transaction(async (tx) => {
        const workflow = await tx.query.workflows.findFirst({
            where: and(eq(workflows.id, workflowId), eq(workflows.userId, userId)),
        });
        if (!workflow) throw new Error("Workflow not found or unauthorized");

        const [insertedNode] = await tx.insert(workflowNodes).values({
            id: node.id,
            workflowId,
            type: node.type,
            positionX: node.position.x,
            positionY: node.position.y,
            config: node.config,
        }).returning();

        return insertedNode;
    });
}


export interface UpdateWorkflowMetadataInput {
    workflowId: string;
    userId: string;
    updates: {
        name?: string;
        description?: string | null;
        status?: "draft" | "active" | "archived";
        isActive?: boolean;
    };
}

/** Update only explicitly supported workflow metadata owned by the caller. */
export async function updateWorkflowMetadata({
    workflowId,
    userId,
    updates,
}: UpdateWorkflowMetadataInput): Promise<Workflow | null> {
    const [updated] = await db.update(workflows)
        .set({ ...updates, updatedAt: new Date() })
        .where(and(eq(workflows.id, workflowId), eq(workflows.userId, userId)))
        .returning();
    return updated ?? null;
}


import type { WorkflowTemplateSnapshot } from "../schemas/workflowTemplateSchema.js";


export async function getWorkflowTemplateSnapshot(input: {
    workflowId: string;
    userId: string;
}): Promise<WorkflowTemplateSnapshot> {
    const [graph, variables] = await Promise.all([
        getWorkflowGraph(input),
        getGlobalVariables(input.workflowId),
    ]);

    const nodes = Object.fromEntries(graph.nodes.map((node) => [
        node.id,
        {
            id: node.id,
            type: node.type,
            position: {
                x: node.positionX ?? 0,
                y: node.positionY ?? 0,
            },
            config: node.config,
        },
    ]));
    const edges = Object.fromEntries(graph.edges.map((edge) => [
        edge.id,
        {
            id: edge.id,
            source: edge.source,
            target: edge.target,
            sourceHandle: edge.sourceHandle ?? undefined,
            targetHandle: edge.targetHandle ?? undefined,
            config: edge.config,
        },
    ]));
    const globalVariablesByKey = Object.fromEntries((variables ?? []).map((variable) => [
        variable.key,
        {
            id: variable.id,
            key: variable.key,
            value: variable.value ?? "",
            type: variable.type,
        },
    ]));

    return {
        graph: { nodes, edges },
        globalVariables: globalVariablesByKey,
    };
}

export interface CreateWorkflowTemplateInput {
    userId: string;
    workflowId: string;
    name: string;
    description?: string;
    snapshot: WorkflowTemplateSnapshot;
    isWorkspaceScoped?: boolean;
    workspaceIds?: string[];
}

async function validateTemplateWorkspaces(userId: string, isWorkspaceScoped: boolean, workspaceIds: string[]) {
    if (!isWorkspaceScoped) return [];
    const uniqueIds = [...new Set(workspaceIds)];
    if (uniqueIds.length === 0) throw new Error("Select at least one workspace for a scoped template");
    const owned = await db.query.workspaces.findMany({
        columns: { id: true },
        where: eq(workspaces.userId, userId),
    });
    const ownedIds = new Set(owned.map((workspace) => workspace.id));
    if (uniqueIds.some((id) => !ownedIds.has(id))) {
        throw new Error("One or more workspaces are not available to this user");
    }
    return uniqueIds;
}

export async function createWorkflowTemplate(input: CreateWorkflowTemplateInput) {
    const workflow = await getWorkflowById(input.workflowId, input.userId);
    if (!workflow) throw new Error("Workflow not found or unauthorized");
    const isWorkspaceScoped = Boolean(input.isWorkspaceScoped);
    const workspaceIds = await validateTemplateWorkspaces(input.userId, isWorkspaceScoped, input.workspaceIds ?? []);
    const existing = await db.query.workflowTemplates.findFirst({
        where: and(eq(workflowTemplates.workflowId, input.workflowId), eq(workflowTemplates.userId, input.userId)),
    });
    const values = {
        userId: input.userId,
        workflowId: input.workflowId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        isWorkspaceScoped,
        workspaceIds,
        snapshot: input.snapshot,
        updatedAt: new Date(),
    };
    if (existing) {
        const [updated] = await db.update(workflowTemplates)
            .set(values)
            .where(and(eq(workflowTemplates.id, existing.id), eq(workflowTemplates.userId, input.userId)))
            .returning();
        return updated;
    }
    const [template] = await db.insert(workflowTemplates).values(values).returning();
    return template;
}

export async function updateWorkflowTemplate(input: {
    userId: string;
    templateId: string;
    name?: string;
    description?: string | null;
    isWorkspaceScoped?: boolean;
    workspaceIds?: string[];
    snapshot?: WorkflowTemplateSnapshot;
}) {
    const existing = await db.query.workflowTemplates.findFirst({
        where: and(eq(workflowTemplates.id, input.templateId), eq(workflowTemplates.userId, input.userId)),
    });
    if (!existing) return null;
    const scoped = input.isWorkspaceScoped ?? existing.isWorkspaceScoped;
    const ids = input.workspaceIds ?? existing.workspaceIds ?? [];
    const validatedIds = await validateTemplateWorkspaces(input.userId, scoped, ids);
    const [updated] = await db.update(workflowTemplates).set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        isWorkspaceScoped: scoped,
        workspaceIds: validatedIds,
        ...(input.snapshot ? { snapshot: input.snapshot } : {}),
        updatedAt: new Date(),
    }).where(and(eq(workflowTemplates.id, input.templateId), eq(workflowTemplates.userId, input.userId))).returning();
    return updated ?? null;
}

export async function deleteWorkflowTemplate(templateId: string, userId: string) {
    const [deleted] = await db.delete(workflowTemplates).where(
        and(eq(workflowTemplates.id, templateId), eq(workflowTemplates.userId, userId)),
    ).returning({ id: workflowTemplates.id });
    return Boolean(deleted);
}

export async function getWorkflowTemplates(userId: string) {
    return db.query.workflowTemplates.findMany({
        columns: {
            id: true,
            workflowId: true,
            name: true,
            description: true,
            isWorkspaceScoped: true,
            workspaceIds: true,
            createdAt: true,
            updatedAt: true,
        },
        where: eq(workflowTemplates.userId, userId),
        orderBy: desc(workflowTemplates.updatedAt),
    });
}

export async function createWorkflowFromTemplate(input: {
    userId: string;
    templateId: string;
    name: string;
    description?: string;
    workspaceId?: string | null;
}) {
    const requestedTemplate = await db.query.workflowTemplates.findFirst({
        where: and(
            eq(workflowTemplates.id, input.templateId),
            eq(workflowTemplates.userId, input.userId),
        ),
    });
    if (!requestedTemplate) throw new Error("Workflow template not found");
    if (requestedTemplate.isWorkspaceScoped &&
        (!input.workspaceId || !(requestedTemplate.workspaceIds ?? []).includes(input.workspaceId))) {
        throw new Error("Workflow template is not available in the selected workspace");
    }
    const workspaceId = input.workspaceId ?? (await getOrCreatePersonalWorkspace(input.userId)).id;

    return db.transaction(async (tx) => {
        const template = await tx.query.workflowTemplates.findFirst({
            where: and(
                eq(workflowTemplates.id, input.templateId),
                eq(workflowTemplates.userId, input.userId),
            ),
        });
        if (!template) throw new Error("Workflow template not found");
        if (template.isWorkspaceScoped &&
            (!input.workspaceId || !(template.workspaceIds ?? []).includes(input.workspaceId))) {
            throw new Error("Workflow template is not available in the selected workspace");
        }
        const membership = await tx.query.workspaceMemberships.findFirst({
            where: and(
                eq(workspaceMemberships.workspaceId, workspaceId),
                eq(workspaceMemberships.userId, input.userId)
            )
        });
        if (!membership || (membership.role !== "admin" && membership.role !== "editor")) {
            throw new Error("Workspace not found or unauthorized");
        }

        const [workflow] = await tx.insert(workflows).values({
            userId: input.userId,
            workspaceId,
            name: input.name.trim(),
            description: input.description?.trim() || template.description || null,
            status: "draft",
            isActive: false,
        }).returning();
        if (!workflow) throw new Error("Unable to create workflow from template");

        const nodes = Object.values(template.snapshot.graph.nodes ?? {}) as any[];
        const edges = Object.values(template.snapshot.graph.edges ?? {}) as any[];
        // Node and edge IDs are globally unique primary keys. A template is a
        // snapshot, so every instantiation receives fresh IDs and remapped links.
        const nodeIdMap = new Map<string, string>(
            nodes.filter((node) => typeof node.id === "string")
                .map((node) => [node.id, randomUUID()]),
        );
        const remapReferences = (value: unknown): unknown => {
            if (typeof value === "string") return nodeIdMap.get(value) ?? value;
            if (Array.isArray(value)) return value.map(remapReferences);
            if (value && typeof value === "object") {
                return Object.fromEntries(Object.entries(value).map(([key, nested]) => [
                    key,
                    remapReferences(nested),
                ]));
            }
            return value;
        };
        if (nodes.length) {
            await tx.insert(workflowNodes).values(nodes.map((node) => ({
                ...convertNodeToDBSchema({
                    ...node,
                    id: nodeIdMap.get(node.id) ?? randomUUID(),
                    config: remapReferences(node.config),
                }),
                workflowId: workflow.id,
            })));
        }
        if (edges.length) {
            await tx.insert(workflowEdges).values(edges.map((edge) => ({
                ...convertEdgeToDBSchema({
                    ...edge,
                    id: randomUUID(),
                    source: nodeIdMap.get(edge.source) ?? edge.source,
                    target: nodeIdMap.get(edge.target) ?? edge.target,
                }),
                workflowId: workflow.id,
            })));
        }
        const variables = Object.values(template.snapshot.globalVariables ?? {}) as Array<{
            key?: string; value?: string; type?: string;
        }>;
        if (variables.length) {
            await tx.insert(globalVariables).values(variables
                .filter((variable) => typeof variable.key === "string" && variable.key.length > 0)
                .map((variable) => ({
                    workflowId: workflow.id,
                    key: variable.key as string,
                    value: typeof variable.value === "string" ? variable.value : "",
                    type: typeof variable.type === "string" ? variable.type : "string",
                })));
        }
        return workflow as Workflow;
    });
}

export interface PersistWorkflowRuntimeArtifactInput {
    workflowId: string;
    userId: string;
    versionNumber: number;
    providerId: string;
    canonicalDigest: string;
    artifactFormat: string;
    artifactId: string;
    artifactRevision: string;
    artifactDigest?: string | null;
    metadata?: Record<string, unknown> | null;
}

/**
 * Persist a provider registration only when it is derived from the exact
 * canonical artifact already stored on an owner-authorized workflow version.
 * The provider mapping is immutable and unique per version/provider/source digest.
 */
export async function persistWorkflowRuntimeArtifact(input: PersistWorkflowRuntimeArtifactInput) {
    const required = [input.providerId, input.artifactFormat, input.artifactId, input.artifactRevision];
    if (required.some((value) => typeof value !== "string" || !value.trim()) ||
        input.providerId.length > 100 || input.artifactFormat.length > 100 ||
        input.artifactId.length > 512 || input.artifactRevision.length > 256 ||
        !/^sha256:[a-f0-9]{64}$/.test(input.canonicalDigest) ||
        (input.artifactDigest != null && input.artifactDigest.length > 512) ||
        !Number.isSafeInteger(input.versionNumber) || input.versionNumber < 1) {
        throw new Error("Invalid provider artifact identity or canonical digest");
    }

    return db.transaction(async (tx) => {
        const workflow = await tx.query.workflows.findFirst({
            columns: { id: true },
            where: and(eq(workflows.id, input.workflowId), eq(workflows.userId, input.userId)),
        });
        if (!workflow) throw new Error("Workflow not found or unauthorized");

        const version = await tx.query.workflowVersions.findFirst({
            where: and(
                eq(workflowVersions.workflowId, input.workflowId),
                eq(workflowVersions.versionNumber, input.versionNumber),
            ),
        });
        if (!version || version.artifactFormat !== "clarity-assembly-v1" ||
            version.artifactDigest !== input.canonicalDigest || !version.artifactContent) {
            throw new Error("Provider artifact does not reference the persisted canonical workflow artifact");
        }

        const existing = await tx.query.workflowRuntimeArtifacts.findFirst({
            where: and(
                eq(workflowRuntimeArtifacts.workflowVersionId, version.id),
                eq(workflowRuntimeArtifacts.providerId, input.providerId),
                eq(workflowRuntimeArtifacts.canonicalDigest, input.canonicalDigest),
            ),
        });
        const matches = (record: typeof existing) => record &&
            record.artifactFormat === input.artifactFormat &&
            record.artifactId === input.artifactId &&
            record.artifactRevision === input.artifactRevision &&
            record.artifactDigest === (input.artifactDigest ?? null) &&
            JSON.stringify(record.metadata ?? null) === JSON.stringify(input.metadata ?? null);
        if (existing) {
            if (!matches(existing)) throw new Error("Provider artifact mapping is immutable and already has a different identity");
            return existing;
        }

        const [inserted] = await tx.insert(workflowRuntimeArtifacts).values({
            workflowVersionId: version.id,
            providerId: input.providerId,
            canonicalDigest: input.canonicalDigest,
            artifactFormat: input.artifactFormat,
            artifactId: input.artifactId,
            artifactRevision: input.artifactRevision,
            artifactDigest: input.artifactDigest ?? null,
            metadata: input.metadata ?? null,
        }).onConflictDoNothing({
            target: [
                workflowRuntimeArtifacts.workflowVersionId,
                workflowRuntimeArtifacts.providerId,
                workflowRuntimeArtifacts.canonicalDigest,
            ],
        }).returning();
        if (inserted) return inserted;

        const concurrent = await tx.query.workflowRuntimeArtifacts.findFirst({
            where: and(
                eq(workflowRuntimeArtifacts.workflowVersionId, version.id),
                eq(workflowRuntimeArtifacts.providerId, input.providerId),
                eq(workflowRuntimeArtifacts.canonicalDigest, input.canonicalDigest),
            ),
        });
        if (matches(concurrent)) return concurrent;
        throw new Error("Provider artifact registration raced with a conflicting immutable mapping");
    });
}

export async function getWorkflowRuntimeArtifact(input: {
    workflowId: string;
    userId: string;
    versionNumber: number;
    providerId: string;
}) {
    const workflow = await db.query.workflows.findFirst({
        columns: { id: true },
        where: and(eq(workflows.id, input.workflowId), eq(workflows.userId, input.userId)),
    });
    if (!workflow) return null;
    const version = await db.query.workflowVersions.findFirst({
        columns: { id: true },
        where: and(
            eq(workflowVersions.workflowId, input.workflowId),
            eq(workflowVersions.versionNumber, input.versionNumber),
        ),
    });
    if (!version) return null;
    return (await db.query.workflowRuntimeArtifacts.findFirst({
        where: and(
            eq(workflowRuntimeArtifacts.workflowVersionId, version.id),
            eq(workflowRuntimeArtifacts.providerId, input.providerId),
        ),
    })) ?? null;
}
