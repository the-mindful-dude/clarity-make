import {db} from "../client.js";
import {
    NewWorkflow,
    NewWorkflowVersion,
    Workflow,
    WorkflowNode,
    WorkflowEdge,
    WorkflowVersion
} from "../types";
import {and, desc, eq} from "drizzle-orm";
import {workflowEdges, workflowNodes, workflows, workflowVersions, workspaces} from "../schemas";
import {convertEdgeToDBSchema, convertNodeToDBSchema} from "@neuron/shared";

export async function createWorkflow(data: NewWorkflow): Promise<Workflow> {
    return db.transaction(async (tx) => {
        if (data.workspaceId) {
            const workspace = await tx.query.workspaces.findFirst({
                where: and(
                    eq(workspaces.id, data.workspaceId),
                    eq(workspaces.userId, data.userId),
                ),
            });

            if (!workspace) {
                throw new Error("Workspace not found or unauthorized");
            }
        }

        const [workflow] = await tx.insert(workflows).values(data as any).returning();
        return workflow as Workflow;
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
