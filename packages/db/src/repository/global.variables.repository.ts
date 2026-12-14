import {db} from "../client.js";
import {globalVariables} from "../schemas/index.js";
import {and, desc, eq, sql} from "drizzle-orm";
import {GlobalVariable} from "../types/index.js";

export async function getGlobalVariables(workflowId: string): Promise<GlobalVariable[] | null> {
    if (!workflowId) throw Error("Missing workflow id, workflow id must be provided.");

    return db.query.globalVariables.findMany({
        where: eq(globalVariables.workflowId, workflowId),
        orderBy: desc(globalVariables.createdAt),
    }) ?? null;
}

export async function saveGlobalVariables(workflowId: string, variables: GlobalVariable[]): Promise<GlobalVariable[]> {
    const keys = new Set<string>();
    for (const variable of variables) {
        if (keys.has(variable.key)) {
            throw new Error(`Duplicate global variable key: ${variable.key}`);
        }
        keys.add(variable.key);
    }

    return db.transaction(async (tx) => {
        // Serialize replacement saves for this workflow. The lock is released
        // automatically when this transaction commits or rolls back.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${workflowId}, 0))`);
        await tx.delete(globalVariables).where(eq(globalVariables.workflowId, workflowId));

        if (variables.length > 0) {
            await tx.insert(globalVariables).values(variables.map((variable) => ({
                key: variable.key,
                value: variable.value,
                type: variable.type ?? "string",
                workflowId,
                updatedAt: new Date(),
            })));
        }

        return variables;
    });
}

export async function getGlobalVariableByWorkflowAndKey(workflowId: string, key: string): Promise<GlobalVariable | null> {
    const result = await db.query.globalVariables.findFirst({
        where: and(eq(globalVariables.workflowId, workflowId), eq(globalVariables.key, key))
    });
    return result ?? null;
}
