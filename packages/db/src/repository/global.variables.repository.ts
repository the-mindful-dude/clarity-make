import {db} from "../client.js";
import {globalVariables} from "../schemas/index.js";
import {and, desc, eq} from "drizzle-orm";
import {GlobalVariable} from "../types/index.js";

export async function getGlobalVariables(workflowId: string): Promise<GlobalVariable[] | null> {
    if (!workflowId) throw Error("Missing workflow id, workflow id must be provided.");

    return db.query.globalVariables.findMany({
        where: eq(globalVariables.workflowId, workflowId),
        orderBy: desc(globalVariables.createdAt),
    }) ?? null;
}

export async function saveGlobalVariables(workflowId: string, variables: GlobalVariable[]): Promise<GlobalVariable[]> {
    return db.transaction(async (tx) => {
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
