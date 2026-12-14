import { workspaces, workflows } from "../schemas/index.js";
import { eq, and, desc } from "drizzle-orm";
import {db} from "../client.js";

export async function createWorkspace(data: { userId: string; name: string; description?: string }) {
    const [newWorkspace] = await db.insert(workspaces)
        .values({
            userId: data.userId,
            name: data.name,
            description: data.description,
        })
        .returning();
    return newWorkspace;
}

export async function getWorkspacesByUser(userId: string) {
    return db.query.workspaces.findMany({
        where: eq(workspaces.userId, userId),
        with: {
            workflows: {
                where: eq(workflows.userId, userId),
            },
        },
        orderBy: [desc(workspaces.createdAt)],
    }) ?? [];
}

export async function updateWorkspace(params: { id: string; userId: string; data: any }) {
    const [updated] = await db.update(workspaces)
        .set({
            ...(typeof params.data?.name === "string" ? { name: params.data.name } : {}),
            ...(typeof params.data?.description === "string" || params.data?.description === null
                ? { description: params.data.description }
                : {}),
            updatedAt: new Date(),
        })
        .where(and(eq(workspaces.id, params.id), eq(workspaces.userId, params.userId)))
        .returning();
    return updated;
}

export async function deleteWorkspace(id: string, userId: string) {
    return db.delete(workspaces)
        .where(and(eq(workspaces.id, id), eq(workspaces.userId, userId)));
}

export async function moveWorkflowToWorkspace(params: {
    workflowId: string;
    workspaceId: string | null;
    userId: string;
}) {
    return db.transaction(async (tx) => {
        if (params.workspaceId !== null) {
            const workspace = await tx.query.workspaces.findFirst({
                where: and(
                    eq(workspaces.id, params.workspaceId),
                    eq(workspaces.userId, params.userId),
                ),
            });

            if (!workspace) {
                throw new Error("Workspace not found or unauthorized");
            }
        }

        const [updatedWorkflow] = await tx.update(workflows)
            .set({ workspaceId: params.workspaceId })
            .where(and(
                eq(workflows.id, params.workflowId),
                eq(workflows.userId, params.userId),
            ))
            .returning();

        return updatedWorkflow;
    });
}
