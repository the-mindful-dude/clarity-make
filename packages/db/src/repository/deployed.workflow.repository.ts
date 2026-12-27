import {DeployedWorkflow, NewDeployedWorkflow} from "../types/index.js";
import {db} from "../client.js";
import {deployedWorkflows, workflows} from "../schemas/index.js";
import {and, desc, eq, sql} from "drizzle-orm";


function deploymentWorkflowOwnerMatches(userId: string) {
    return sql`exists (
        select 1 from ${workflows}
        where ${workflows.id} = ${deployedWorkflows.workflowId}
          and ${workflows.userId} = ${userId}
    )`;
}

export class DeploymentOwnershipError extends Error {
    constructor() {
        super("Workflow not found or unauthorized");
        this.name = "DeploymentOwnershipError";
    }
}

export async function getDeploymentById(id: string): Promise<Partial<DeployedWorkflow>> {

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
        })
        .from(deployedWorkflows)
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

    return deployment as Partial<DeployedWorkflow>;
}

export async function saveDeployWorkflowData(workflowId: string, data: NewDeployedWorkflow) {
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

        const [newDeployment] = await tx
            .insert(deployedWorkflows)
            .values({
                id: data.id,
                workflowId,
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
            .returning({
            id: deployedWorkflows.id,
            workflowId: deployedWorkflows.workflowId,
            name: deployedWorkflows.name,
            private: deployedWorkflows.private,
            isActive: deployedWorkflows.isActive,
            createdAt: deployedWorkflows.createdAt,
            updatedAt: deployedWorkflows.updatedAt,
        });

        return newDeployment;
    });
}


export async function getDeploymentsByUserId(userId: string) {
    return await db.query.deployedWorkflows.findMany({
        where: and(eq(deployedWorkflows.userId, userId), deploymentWorkflowOwnerMatches(userId)),
        orderBy: (d: any, { desc }: {desc: any}) => [desc(d.createdAt)]
    })
}

/**
 * Get single deployment by workflowId
 */
export async function getDeploymentByWorkflowId(workflowId: string, userId: string) {
    const [deployment] = await db
        .select({
            id: deployedWorkflows.id,
            workflowId: deployedWorkflows.workflowId,
            name: deployedWorkflows.name,
            private: deployedWorkflows.private,
            isActive: deployedWorkflows.isActive,
            createdAt: deployedWorkflows.createdAt,
            updatedAt: deployedWorkflows.updatedAt,
        })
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
        .select({
            id: deployedWorkflows.id,
            workflowId: deployedWorkflows.workflowId,
            name: deployedWorkflows.name,
            private: deployedWorkflows.private,
            isActive: deployedWorkflows.isActive,
            createdAt: deployedWorkflows.createdAt,
            updatedAt: deployedWorkflows.updatedAt,
        })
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
        .returning({
            id: deployedWorkflows.id,
            workflowId: deployedWorkflows.workflowId,
            name: deployedWorkflows.name,
            private: deployedWorkflows.private,
            isActive: deployedWorkflows.isActive,
            createdAt: deployedWorkflows.createdAt,
            updatedAt: deployedWorkflows.updatedAt,
        });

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
        .returning()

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
        .returning()

    return updated ?? null
}