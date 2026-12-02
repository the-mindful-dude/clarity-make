
import { eq, and, asc, sql } from "drizzle-orm";
import {NewExecutionLog} from "../types";
import {executionLogs, executions, workflows} from "../schemas";
import {db} from "../client.js";

function executionLogOwnerMatches(userId: string) {
    return sql`exists (
        select 1 from ${executions}
        inner join ${workflows}
            on ${workflows.id} = ${executions.workflowId}
        where ${executions.id} = ${executionLogs.executionId}
          and ${executions.workflowId} = ${executionLogs.workflowId}
          and ${executions.userId} = ${userId}
          and ${workflows.userId} = ${userId}
    )`;
}

export async function createExecutionLog(data: NewExecutionLog) {
    const log = await db.transaction(async (tx) => {
        const [ownedExecution] = await tx
            .select({ id: executions.id })
            .from(executions)
            .innerJoin(workflows, eq(executions.workflowId, workflows.id))
            .where(and(
                eq(executions.id, data.executionId),
                eq(executions.workflowId, data.workflowId),
                eq(executions.userId, data.userId),
                eq(workflows.userId, data.userId),
            ))
            .limit(1);

        if (!ownedExecution) {
            throw new Error("Execution not found or unauthorized");
        }

        const [created] = await tx
            .insert(executionLogs)
            .values(data)
            .returning();

        return created;
    });

    return log;
}


export async function updateExecutionLog(
    id: string,
    data: Partial<NewExecutionLog>,
    userId?: string
) {
    const [updated] = await db
        .update(executionLogs)
        .set(data)
        .where(
            userId === undefined
                ? eq(executionLogs.id, id)
                : and(
                    eq(executionLogs.id, id),
                    eq(executionLogs.userId, userId),
                    executionLogOwnerMatches(userId),
                )
        )
        .returning();

    return updated;
}


export async function getExecutionLogsByExecutionId(
    userId: string,
    executionId: string
) {
    return db
        .select({
            id: executionLogs.id,
            executionId: executionLogs.executionId,
            workflowId: executionLogs.workflowId,
            userId: executionLogs.userId,
            nodeId: executionLogs.nodeId,
            nodeType: executionLogs.nodeType,
            nodeLabel: executionLogs.nodeLabel,
            status: executionLogs.status,
            input: executionLogs.input,
            output: executionLogs.output,
            error: executionLogs.error,
            startedAt: executionLogs.startedAt,
            finishedAt: executionLogs.finishedAt,
            durationMs: executionLogs.durationMs,
            order: executionLogs.order,
            createdAt: executionLogs.createdAt,
        })
        .from(executionLogs)
        .innerJoin(executions, eq(executionLogs.executionId, executions.id))
        .innerJoin(workflows, eq(executions.workflowId, workflows.id))
        .where(
            and(
                eq(executionLogs.executionId, executionId),
                eq(executionLogs.userId, userId),
                eq(executionLogs.workflowId, executions.workflowId),
                eq(executions.userId, userId),
                eq(workflows.userId, userId),
            )
        )
        .orderBy(asc(executionLogs.order));
}


export async function deleteExecutionLogsByExecutionId(
    userId: string,
    executionId: string
) {
    return db
        .delete(executionLogs)
        .where(
            and(
                eq(executionLogs.executionId, executionId),
                eq(executionLogs.userId, userId),
                executionLogOwnerMatches(userId),
            )
        )
        .returning({ id: executionLogs.id });
}