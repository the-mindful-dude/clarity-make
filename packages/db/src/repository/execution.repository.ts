import {randomUUID} from "node:crypto";
import {executions, executionLogs, workflows, workflowVersions} from "../schemas/index.js";
import {db} from "../client.js";
import {and, asc, eq, gt, inArray, isNotNull, isNull, lte, notInArray, or} from "drizzle-orm";
import { sql } from "drizzle-orm";
import {workflowRuntimeBroadcast} from "../realtime/workflowBroadcast.js";
import {RuntimeActionType} from "@neuron/shared";

function executionWorkflowOwnerMatches(userId: string) {
    return sql`exists (
        select 1 from ${workflows}
        where ${workflows.id} = ${executions.workflowId}
          and ${workflows.userId} = ${userId}
    )`;
}

type CreateExecutionInput = {
    workflowId: string;
    workflowVersionId?: string;
    userId: string;
};

export class ExecutionOwnershipError extends Error {
    constructor(message = "Workflow not found or unauthorized") {
        super(message);
        this.name = "ExecutionOwnershipError";
    }
}

export class ExecutionStateConflictError extends Error {
    readonly code = "EXECUTION_STATE_CONFLICT";
    constructor(readonly executionId: string, readonly currentStatus: string, attemptedStatus: string) {
        super("Execution " + executionId + " is already in state " + currentStatus + "; cannot transition to " + attemptedStatus);
        this.name = "ExecutionStateConflictError";
    }
}

export class ExecutionActiveDeletionError extends Error {
    readonly code = "EXECUTION_ACTIVE";
    constructor(readonly executionId: string) {
        super("Active executions cannot be deleted. Cancel the runtime execution first.");
        this.name = "ExecutionActiveDeletionError";
    }
}

export class ExecutionLeaseConflictError extends Error {
    readonly code = "EXECUTION_LEASE_CONFLICT";
    constructor(readonly executionId: string) {
        super("Execution " + executionId + " is no longer owned by this reconciliation lease.");
        this.name = "ExecutionLeaseConflictError";
    }
}

export async function createExecution(input: CreateExecutionInput) {
    const execution = await db.transaction(async (tx) => {
        const [workflow] = await tx
            .select({ id: workflows.id })
            .from(workflows)
            .where(and(
                eq(workflows.id, input.workflowId),
                eq(workflows.userId, input.userId),
            ))
            .limit(1);

        if (!workflow) {
            throw new ExecutionOwnershipError();
        }

        if (input.workflowVersionId) {
            const [version] = await tx
                .select({ id: workflowVersions.id })
                .from(workflowVersions)
                .where(and(
                    eq(workflowVersions.id, input.workflowVersionId),
                    eq(workflowVersions.workflowId, input.workflowId),
                ))
                .limit(1);

            if (!version) {
                throw new ExecutionOwnershipError("Workflow version not found or unauthorized");
            }
        }

        const [created] = await tx
            .insert(executions)
            .values({
                workflowId: input.workflowId,
                workflowVersionId: input.workflowVersionId,
                userId: input.userId,
                status: "pending",
            })
            .returning();

        return created;
    });

    // Broadcast only after the ownership check and execution insert have committed.
    const { dispatch } = workflowRuntimeBroadcast(input.workflowId);
    await dispatch(RuntimeActionType.ADD_EXECUTION, { execution });
    return execution;
}

export async function getExecutionsByUser(userId: string) {
    return await db.query.executions.findMany({
        where: and(
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ),
        with: {
            workflow: true,
            logs: {
                where: eq(executionLogs.userId, userId),
            },
        },
        orderBy: (exec: { startedAt: any; }, {desc}: any) => [desc(exec.startedAt)],
    });
}


export async function getExecutionsByWorkflow(userId: string, workflowId: string, limit = 7) {
    return await db.query.executions.findMany({
        where: and(
            eq(executions.userId, userId),
            eq(executions.workflowId, workflowId),
            executionWorkflowOwnerMatches(userId),
        ),
        limit,
        orderBy: (exec: { startedAt: any; }, {desc}: any) => [desc(exec.startedAt)],
    });
}


export async function getExecutionById(userId: string, executionId: string) {
    return await db.query.executions.findFirst({
        where: and(
            eq(executions.id, executionId),
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ),
        with: {
            workflow: true,
            logs: {
                where: eq(executionLogs.userId, userId),
            },
        },
    });
}


export async function updateExecutionStatus(params: {
    executionId: string;
    userId: string;
    status: "pending" | "running" | "success" | "failed" | "timeout" | "cancelled";
    finishedAt?: Date;
    result?: any;
    runtimeProviderStatus?: string;
    runtimeReconciliationLeaseToken?: string;
}, workflowId?: string) {

    // workflowId is optional for this repository operation; only broadcast
    // when a channel can be derived from it.
    const runtimeBroadcast = workflowId
        ? workflowRuntimeBroadcast(workflowId)
        : undefined;

    const ownershipConditions = [
        eq(executions.id, params.executionId),
        eq(executions.userId, params.userId),
        executionWorkflowOwnerMatches(params.userId),
    ];
    if (workflowId) ownershipConditions.push(eq(executions.workflowId, workflowId));

    const leaseCheckTime = new Date();
    const isTerminal = ["success", "failed", "timeout", "cancelled"].includes(params.status);
    const isStarting = params.status === "running";
    const isPending = params.status === "pending";
    const [updated] = await db
        .update(executions)
        .set({
            status: params.status,
            finishedAt: isTerminal ? (params.finishedAt ?? new Date()) : params.finishedAt,
            result: params.result,
            runtimeProviderStatus: params.runtimeProviderStatus,
            ...(isTerminal ? {
                runtimeReconciliationLeaseToken: null,
                runtimeReconciliationLeaseUntil: null,
            } : {}),
        })
        .where(and(
            ...ownershipConditions,
            ...(params.runtimeReconciliationLeaseToken ? [
                eq(executions.runtimeReconciliationLeaseToken, params.runtimeReconciliationLeaseToken),
                gt(executions.runtimeReconciliationLeaseUntil, leaseCheckTime),
            ] : []),
            ...(isTerminal ? [inArray(executions.status, ["pending", "running"])] : []),
            ...(isStarting || isPending ? [eq(executions.status, "pending")] : []),
        ))
        .returning();

    if (!updated) {
        // The UPDATE is the compare-and-set boundary. Read only within the
        // caller ownership scope to distinguish a lost transition race from
        // a genuinely missing or unauthorized execution.
        const existing = await db.query.executions.findFirst({
            where: and(...ownershipConditions),
            columns: { id: true, status: true, runtimeReconciliationLeaseToken: true, runtimeReconciliationLeaseUntil: true },
        });
        if (existing && params.runtimeReconciliationLeaseToken &&
            (existing.runtimeReconciliationLeaseToken !== params.runtimeReconciliationLeaseToken ||
             !existing.runtimeReconciliationLeaseUntil ||
             existing.runtimeReconciliationLeaseUntil <= leaseCheckTime) &&
            (existing.status === "pending" || existing.status === "running")) {
            throw new ExecutionLeaseConflictError(params.executionId);
        }
        if (existing && (isTerminal || isStarting || isPending) && existing.status !== params.status) {
            throw new ExecutionStateConflictError(params.executionId, existing.status, params.status);
        }
        if (existing && params.runtimeReconciliationLeaseToken &&
            existing.runtimeReconciliationLeaseToken !== params.runtimeReconciliationLeaseToken) {
            throw new ExecutionLeaseConflictError(params.executionId);
        }
        throw new Error(`Execution ${params.executionId} not found`);
    }

    if (runtimeBroadcast) {
        await runtimeBroadcast.dispatch(RuntimeActionType.UPDATE_EXECUTION, {
            executionId: updated.id,
            payload: {
                status: params.status,
                finishedAt: updated.finishedAt,
                result: updated.result,
            }
        });
    }

    return updated;
}



export async function attachRuntimeExecutionIdentity(input: {
    executionId: string;
    userId: string;
    workflowId: string;
    providerId: string;
    instanceId: string;
    runtimeExecutionId: string;
    providerStatus: string;
}) {
    const [updated] = await db.update(executions).set({
        runtimeProviderId: input.providerId,
        runtimeInstanceId: input.instanceId,
        runtimeExecutionId: input.runtimeExecutionId,
        runtimeProviderStatus: input.providerStatus,
    }).where(and(
        eq(executions.id, input.executionId),
        eq(executions.userId, input.userId),
        eq(executions.workflowId, input.workflowId),
        executionWorkflowOwnerMatches(input.userId),
        // Provider startup can race with a local cancellation/terminal write.
        // Attach identity to the same owned execution without reopening its state.
        or(
            and(
                isNull(executions.runtimeProviderId),
                isNull(executions.runtimeInstanceId),
                isNull(executions.runtimeExecutionId),
            ),
            and(
                eq(executions.runtimeProviderId, input.providerId),
                eq(executions.runtimeInstanceId, input.instanceId),
                eq(executions.runtimeExecutionId, input.runtimeExecutionId),
            ),
        ),
    )).returning();

    if (updated) return updated;
    const existing = await db.query.executions.findFirst({
        where: and(
            eq(executions.id, input.executionId),
            eq(executions.userId, input.userId),
            eq(executions.workflowId, input.workflowId),
            eq(executions.runtimeProviderId, input.providerId),
            eq(executions.runtimeInstanceId, input.instanceId),
            eq(executions.runtimeExecutionId, input.runtimeExecutionId),
        ),
    });
    if (existing &&
        existing.runtimeProviderId === input.providerId &&
        existing.runtimeInstanceId === input.instanceId &&
        existing.runtimeExecutionId === input.runtimeExecutionId) {
        return existing;
    }
    throw new Error(`Execution ${input.executionId} cannot accept the supplied runtime identity`);
}


export interface ClaimedRuntimeExecution {
    id: string;
    workflowId: string;
    userId: string;
    status: "pending" | "running";
    runtimeProviderId: string;
    runtimeInstanceId: string;
    runtimeExecutionId: string;
    runtimeReconciliationLeaseToken: string;
    runtimeReconciliationFailureCount: number;
}

/**
 * Claims a bounded batch using row locks and SKIP LOCKED. The lease is durable
 * across process restarts; an expired lease can be reclaimed by another worker.
 */
export async function claimRuntimeExecutionsForReconciliation(input: {
    batchSize?: number;
    leaseMs?: number;
    now?: Date;
} = {}): Promise<ClaimedRuntimeExecution[]> {
    const batchSize = input.batchSize ?? 25;
    const leaseMs = input.leaseMs ?? 5 * 60_000;
    const now = input.now ?? new Date();
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 250 ||
        !Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 30 * 60_000 ||
        !Number.isFinite(now.getTime())) {
        throw new RangeError("Runtime reconciliation claim configuration is invalid.");
    }

    return db.transaction(async (tx) => {
        const candidates = await tx.select({
            id: executions.id,
            workflowId: executions.workflowId,
            userId: executions.userId,
            status: executions.status,
            runtimeProviderId: executions.runtimeProviderId,
            runtimeInstanceId: executions.runtimeInstanceId,
            runtimeExecutionId: executions.runtimeExecutionId,
            runtimeReconciliationFailureCount: executions.runtimeReconciliationFailureCount,
        }).from(executions).where(and(
            // Identity may arrive after a terminal transition won locally (for
        // example, cancellation racing with provider.start). Persisting the
        // identity is safe because this update never changes execution status.

            isNotNull(executions.runtimeProviderId),
            isNotNull(executions.runtimeInstanceId),
            isNotNull(executions.runtimeExecutionId),
            or(
                isNull(executions.runtimeReconciliationLeaseUntil),
                lte(executions.runtimeReconciliationLeaseUntil, now),
            ),
        )).orderBy(asc(executions.startedAt)).limit(batchSize).for("update", { skipLocked: true });

        if (candidates.length === 0) return [];
        const leaseToken = randomUUID();
        const leaseUntil = new Date(now.getTime() + leaseMs);
        const claimed = await tx.update(executions).set({
            runtimeReconciliationLeaseToken: leaseToken,
            runtimeReconciliationLeaseUntil: leaseUntil,
        }).where(inArray(executions.id, candidates.map(row => row.id))).returning({
            id: executions.id,
            workflowId: executions.workflowId,
            userId: executions.userId,
            status: executions.status,
            runtimeProviderId: executions.runtimeProviderId,
            runtimeInstanceId: executions.runtimeInstanceId,
            runtimeExecutionId: executions.runtimeExecutionId,
            runtimeReconciliationFailureCount: executions.runtimeReconciliationFailureCount,
        });

        const result: ClaimedRuntimeExecution[] = [];
        for (const row of claimed) {
            if (!row.runtimeProviderId || !row.runtimeInstanceId || !row.runtimeExecutionId ||
                (row.status !== "pending" && row.status !== "running")) {
                continue;
            }
            result.push({
                id: row.id,
                workflowId: row.workflowId,
                userId: row.userId,
                status: row.status,
                runtimeProviderId: row.runtimeProviderId,
                runtimeInstanceId: row.runtimeInstanceId,
                runtimeExecutionId: row.runtimeExecutionId,
                runtimeReconciliationLeaseToken: leaseToken,
                runtimeReconciliationFailureCount: row.runtimeReconciliationFailureCount,
            });
        }
        return result;
    });
}

/** Releases only the lease held by this claimant; stale workers cannot release a newer claim. */
export async function releaseRuntimeExecutionReconciliationLease(input: {
    executionId: string;
    leaseToken: string;
    retryAfterMs?: number;
    failureCountAction?: "increment" | "reset";
}): Promise<boolean> {
    const retryAfterMs = input.retryAfterMs ?? 0;
    if (!Number.isSafeInteger(retryAfterMs) || retryAfterMs < 0 || retryAfterMs > 30 * 60_000) {
        throw new RangeError("Runtime reconciliation retry delay is invalid.");
    }
    const schedule = retryAfterMs > 0 ? {
        // Keep the current fencing token until the scheduled time. A new claimant
        // replaces it atomically after expiry; stale claimants cannot release it.
        runtimeReconciliationLeaseUntil: new Date(Date.now() + retryAfterMs),
    } : {
        runtimeReconciliationLeaseToken: null,
        runtimeReconciliationLeaseUntil: null,
    };
    const failureCount = input.failureCountAction === "increment"
        ? { runtimeReconciliationFailureCount: sql`least(${executions.runtimeReconciliationFailureCount} + 1, 30)` }
        : input.failureCountAction === "reset"
            ? { runtimeReconciliationFailureCount: 0 }
            : {};
    const [released] = await db.update(executions).set({ ...schedule, ...failureCount }).where(and(
        eq(executions.id, input.executionId),
        eq(executions.runtimeReconciliationLeaseToken, input.leaseToken),
    )).returning({ id: executions.id });
    return Boolean(released);
}

export async function deleteExecution(userId: string, executionId: string) {
    const ownershipConditions = [
        eq(executions.id, executionId),
        eq(executions.userId, userId),
        executionWorkflowOwnerMatches(userId),
    ];
    const [deleted] = await db
        .delete(executions)
        .where(and(
            ...ownershipConditions,
            notInArray(executions.status, ["pending", "running"]),
        ))
        .returning();

    if (deleted) return deleted;

    const existing = await db.query.executions.findFirst({
        where: and(...ownershipConditions),
        columns: { id: true, status: true },
    });
    if (existing && (existing.status === "pending" || existing.status === "running")) {
        throw new ExecutionActiveDeletionError(executionId);
    }
    return undefined;
}

export async function deleteExecutionsByWorkflow(userId: string, workflowId: string) {
    const deleted = await db
        .delete(executions)
        .where(and(
            eq(executions.userId, userId),
            eq(executions.workflowId, workflowId),
            executionWorkflowOwnerMatches(userId),
            notInArray(executions.status, ["pending", "running"]),
        ))
        .returning({ id: executions.id });

    return { deletedCount: deleted.length };
}


export async function getExecutionMetrics(userId: string) {
    const [metrics] = await db
        .select({
            total: sql<number>`count(*)`,
            success: sql<number>`count(*) filter (where status = 'success')`,
            failed: sql<number>`count(*) filter (where status = 'failed')`,
            timeout: sql<number>`count(*) filter (where status = 'timeout')`,
            cancelled: sql<number>`count(*) filter (where status = 'cancelled')`,
            pending: sql<number>`count(*) filter (where status = 'pending')`,
            running: sql<number>`count(*) filter (where status = 'running')`,
        })
        .from(executions)
        .where(and(
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ));

    return metrics;
}


export async function getRecentExecutions(userId: string, limit = 20) {
    return await db.query.executions.findMany({
        where: and(
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ),
        orderBy: (exec: { startedAt: any; }, {desc}: any) => [desc(exec.startedAt)],
        limit,
    });
}



import {executions, executionLogs, workflows, workflowVersions} from "../schemas/index.js";
import {db} from "../client.js";
import {and, asc, eq, gt, inArray, isNotNull, isNull, lte, notInArray, or} from "drizzle-orm";
import { sql } from "drizzle-orm";
import {workflowRuntimeBroadcast} from "../realtime/workflowBroadcast.js";
import {RuntimeActionType} from "@neuron/shared";

function executionWorkflowOwnerMatches(userId: string) {
    return sql`exists (
        select 1 from ${workflows}
        where ${workflows.id} = ${executions.workflowId}
          and ${workflows.userId} = ${userId}
    )`;
}

type CreateExecutionInput = {
    workflowId: string;
    workflowVersionId?: string;
    userId: string;
};

export class ExecutionOwnershipError extends Error {
    constructor(message = "Workflow not found or unauthorized") {
        super(message);
        this.name = "ExecutionOwnershipError";
    }
}

export class ExecutionStateConflictError extends Error {
    readonly code = "EXECUTION_STATE_CONFLICT";
    constructor(readonly executionId: string, readonly currentStatus: string, attemptedStatus: string) {
        super("Execution " + executionId + " is already in state " + currentStatus + "; cannot transition to " + attemptedStatus);
        this.name = "ExecutionStateConflictError";
    }
}

export class ExecutionActiveDeletionError extends Error {
    readonly code = "EXECUTION_ACTIVE";
    constructor(readonly executionId: string) {
        super("Active executions cannot be deleted. Cancel the runtime execution first.");
        this.name = "ExecutionActiveDeletionError";
    }
}

export class ExecutionLeaseConflictError extends Error {
    readonly code = "EXECUTION_LEASE_CONFLICT";
    constructor(readonly executionId: string) {
        super("Execution " + executionId + " is no longer owned by this reconciliation lease.");
        this.name = "ExecutionLeaseConflictError";
    }
}

export async function createExecution(input: CreateExecutionInput) {
    const execution = await db.transaction(async (tx) => {
        const [workflow] = await tx
            .select({ id: workflows.id })
            .from(workflows)
            .where(and(
                eq(workflows.id, input.workflowId),
                eq(workflows.userId, input.userId),
            ))
            .limit(1);

        if (!workflow) {
            throw new ExecutionOwnershipError();
        }

        if (input.workflowVersionId) {
            const [version] = await tx
                .select({ id: workflowVersions.id })
                .from(workflowVersions)
                .where(and(
                    eq(workflowVersions.id, input.workflowVersionId),
                    eq(workflowVersions.workflowId, input.workflowId),
                ))
                .limit(1);

            if (!version) {
                throw new ExecutionOwnershipError("Workflow version not found or unauthorized");
            }
        }

        const [created] = await tx
            .insert(executions)
            .values({
                workflowId: input.workflowId,
                workflowVersionId: input.workflowVersionId,
                userId: input.userId,
                status: "pending",
            })
            .returning();

        return created;
    });

    // Broadcast only after the ownership check and execution insert have committed.
    const { dispatch } = workflowRuntimeBroadcast(input.workflowId);
    await dispatch(RuntimeActionType.ADD_EXECUTION, { execution });
    return execution;
}

export async function getExecutionsByUser(userId: string) {
    return await db.query.executions.findMany({
        where: and(
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ),
        with: {
            workflow: true,
            logs: {
                where: eq(executionLogs.userId, userId),
            },
        },
        orderBy: (exec: { startedAt: any; }, {desc}: any) => [desc(exec.startedAt)],
    });
}


export async function getExecutionsByWorkflow(userId: string, workflowId: string, limit = 7) {
    return await db.query.executions.findMany({
        where: and(
            eq(executions.userId, userId),
            eq(executions.workflowId, workflowId),
            executionWorkflowOwnerMatches(userId),
        ),
        limit,
        orderBy: (exec: { startedAt: any; }, {desc}: any) => [desc(exec.startedAt)],
    });
}


export async function getExecutionById(userId: string, executionId: string) {
    return await db.query.executions.findFirst({
        where: and(
            eq(executions.id, executionId),
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ),
        with: {
            workflow: true,
            logs: {
                where: eq(executionLogs.userId, userId),
            },
        },
    });
}


export async function updateExecutionStatus(params: {
    executionId: string;
    userId: string;
    status: "pending" | "running" | "success" | "failed" | "timeout" | "cancelled";
    finishedAt?: Date;
    result?: any;
    runtimeProviderStatus?: string;
    runtimeReconciliationLeaseToken?: string;
}, workflowId?: string) {

    // workflowId is optional for this repository operation; only broadcast
    // when a channel can be derived from it.
    const runtimeBroadcast = workflowId
        ? workflowRuntimeBroadcast(workflowId)
        : undefined;

    const ownershipConditions = [
        eq(executions.id, params.executionId),
        eq(executions.userId, params.userId),
        executionWorkflowOwnerMatches(params.userId),
    ];
    if (workflowId) ownershipConditions.push(eq(executions.workflowId, workflowId));

    const leaseCheckTime = new Date();
    const isTerminal = ["success", "failed", "timeout", "cancelled"].includes(params.status);
    const isStarting = params.status === "running";
    const isPending = params.status === "pending";
    const [updated] = await db
        .update(executions)
        .set({
            status: params.status,
            finishedAt: isTerminal ? (params.finishedAt ?? new Date()) : params.finishedAt,
            result: params.result,
            runtimeProviderStatus: params.runtimeProviderStatus,
            ...(isTerminal ? {
                runtimeReconciliationLeaseToken: null,
                runtimeReconciliationLeaseUntil: null,
            } : {}),
        })
        .where(and(
            ...ownershipConditions,
            ...(params.runtimeReconciliationLeaseToken ? [
                eq(executions.runtimeReconciliationLeaseToken, params.runtimeReconciliationLeaseToken),
                gt(executions.runtimeReconciliationLeaseUntil, leaseCheckTime),
            ] : []),
            ...(isTerminal ? [inArray(executions.status, ["pending", "running"])] : []),
            ...(isStarting || isPending ? [eq(executions.status, "pending")] : []),
        ))
        .returning();

    if (!updated) {
        // The UPDATE is the compare-and-set boundary. Read only within the
        // caller ownership scope to distinguish a lost transition race from
        // a genuinely missing or unauthorized execution.
        const existing = await db.query.executions.findFirst({
            where: and(...ownershipConditions),
            columns: { id: true, status: true, runtimeReconciliationLeaseToken: true, runtimeReconciliationLeaseUntil: true },
        });
        if (existing && params.runtimeReconciliationLeaseToken &&
            (existing.runtimeReconciliationLeaseToken !== params.runtimeReconciliationLeaseToken ||
             !existing.runtimeReconciliationLeaseUntil ||
             existing.runtimeReconciliationLeaseUntil <= leaseCheckTime) &&
            (existing.status === "pending" || existing.status === "running")) {
            throw new ExecutionLeaseConflictError(params.executionId);
        }
        if (existing && (isTerminal || isStarting || isPending) && existing.status !== params.status) {
            throw new ExecutionStateConflictError(params.executionId, existing.status, params.status);
        }
        if (existing && params.runtimeReconciliationLeaseToken &&
            existing.runtimeReconciliationLeaseToken !== params.runtimeReconciliationLeaseToken) {
            throw new ExecutionLeaseConflictError(params.executionId);
        }
        throw new Error(`Execution ${params.executionId} not found`);
    }

    if (runtimeBroadcast) {
        await runtimeBroadcast.dispatch(RuntimeActionType.UPDATE_EXECUTION, {
            executionId: updated.id,
            payload: {
                status: params.status,
                finishedAt: updated.finishedAt,
                result: updated.result,
            }
        });
    }

    return updated;
}



export async function attachRuntimeExecutionIdentity(input: {
    executionId: string;
    userId: string;
    workflowId: string;
    providerId: string;
    instanceId: string;
    runtimeExecutionId: string;
    providerStatus: string;
}) {
    const [updated] = await db.update(executions).set({
        runtimeProviderId: input.providerId,
        runtimeInstanceId: input.instanceId,
        runtimeExecutionId: input.runtimeExecutionId,
        runtimeProviderStatus: input.providerStatus,
    }).where(and(
        eq(executions.id, input.executionId),
        eq(executions.userId, input.userId),
        eq(executions.workflowId, input.workflowId),
        executionWorkflowOwnerMatches(input.userId),
        // Provider startup can race with a local cancellation/terminal write.
        // Attach identity to the same owned execution without reopening its state.
        or(
            and(
                isNull(executions.runtimeProviderId),
                isNull(executions.runtimeInstanceId),
                isNull(executions.runtimeExecutionId),
            ),
            and(
                eq(executions.runtimeProviderId, input.providerId),
                eq(executions.runtimeInstanceId, input.instanceId),
                eq(executions.runtimeExecutionId, input.runtimeExecutionId),
            ),
        ),
    )).returning();

    if (updated) return updated;
    const existing = await db.query.executions.findFirst({
        where: and(
            eq(executions.id, input.executionId),
            eq(executions.userId, input.userId),
            eq(executions.workflowId, input.workflowId),
            eq(executions.runtimeProviderId, input.providerId),
            eq(executions.runtimeInstanceId, input.instanceId),
            eq(executions.runtimeExecutionId, input.runtimeExecutionId),
        ),
    });
    if (existing &&
        existing.runtimeProviderId === input.providerId &&
        existing.runtimeInstanceId === input.instanceId &&
        existing.runtimeExecutionId === input.runtimeExecutionId) {
        return existing;
    }
    throw new Error(`Execution ${input.executionId} cannot accept the supplied runtime identity`);
}


export interface ClaimedRuntimeExecution {
    id: string;
    workflowId: string;
    userId: string;
    status: "pending" | "running";
    runtimeProviderId: string;
    runtimeInstanceId: string;
    runtimeExecutionId: string;
    runtimeReconciliationLeaseToken: string;
    runtimeReconciliationFailureCount: number;
}

/**
 * Claims a bounded batch using row locks and SKIP LOCKED. The lease is durable
 * across process restarts; an expired lease can be reclaimed by another worker.
 */
export async function claimRuntimeExecutionsForReconciliation(input: {
    batchSize?: number;
    leaseMs?: number;
    now?: Date;
} = {}): Promise<ClaimedRuntimeExecution[]> {
    const batchSize = input.batchSize ?? 25;
    const leaseMs = input.leaseMs ?? 5 * 60_000;
    const now = input.now ?? new Date();
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 250 ||
        !Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 30 * 60_000 ||
        !Number.isFinite(now.getTime())) {
        throw new RangeError("Runtime reconciliation claim configuration is invalid.");
    }

    return db.transaction(async (tx) => {
        const candidates = await tx.select({
            id: executions.id,
            workflowId: executions.workflowId,
            userId: executions.userId,
            status: executions.status,
            runtimeProviderId: executions.runtimeProviderId,
            runtimeInstanceId: executions.runtimeInstanceId,
            runtimeExecutionId: executions.runtimeExecutionId,
            runtimeReconciliationFailureCount: executions.runtimeReconciliationFailureCount,
        }).from(executions).where(and(
            // Identity may arrive after a terminal transition won locally (for
        // example, cancellation racing with provider.start). Persisting the
        // identity is safe because this update never changes execution status.

            isNotNull(executions.runtimeProviderId),
            isNotNull(executions.runtimeInstanceId),
            isNotNull(executions.runtimeExecutionId),
            or(
                isNull(executions.runtimeReconciliationLeaseUntil),
                lte(executions.runtimeReconciliationLeaseUntil, now),
            ),
        )).orderBy(asc(executions.startedAt)).limit(batchSize).for("update", { skipLocked: true });

        if (candidates.length === 0) return [];
        const leaseToken = randomUUID();
        const leaseUntil = new Date(now.getTime() + leaseMs);
        const claimed = await tx.update(executions).set({
            runtimeReconciliationLeaseToken: leaseToken,
            runtimeReconciliationLeaseUntil: leaseUntil,
        }).where(inArray(executions.id, candidates.map(row => row.id))).returning({
            id: executions.id,
            workflowId: executions.workflowId,
            userId: executions.userId,
            status: executions.status,
            runtimeProviderId: executions.runtimeProviderId,
            runtimeInstanceId: executions.runtimeInstanceId,
            runtimeExecutionId: executions.runtimeExecutionId,
            runtimeReconciliationFailureCount: executions.runtimeReconciliationFailureCount,
        });

        const result: ClaimedRuntimeExecution[] = [];
        for (const row of claimed) {
            if (!row.runtimeProviderId || !row.runtimeInstanceId || !row.runtimeExecutionId ||
                (row.status !== "pending" && row.status !== "running")) {
                continue;
            }
            result.push({
                id: row.id,
                workflowId: row.workflowId,
                userId: row.userId,
                status: row.status,
                runtimeProviderId: row.runtimeProviderId,
                runtimeInstanceId: row.runtimeInstanceId,
                runtimeExecutionId: row.runtimeExecutionId,
                runtimeReconciliationLeaseToken: leaseToken,
                runtimeReconciliationFailureCount: row.runtimeReconciliationFailureCount,
            });
        }
        return result;
    });
}

/** Releases only the lease held by this claimant; stale workers cannot release a newer claim. */
export async function releaseRuntimeExecutionReconciliationLease(input: {
    executionId: string;
    leaseToken: string;
    retryAfterMs?: number;
    failureCountAction?: "increment" | "reset";
}): Promise<boolean> {
    const retryAfterMs = input.retryAfterMs ?? 0;
    if (!Number.isSafeInteger(retryAfterMs) || retryAfterMs < 0 || retryAfterMs > 30 * 60_000) {
        throw new RangeError("Runtime reconciliation retry delay is invalid.");
    }
    const schedule = retryAfterMs > 0 ? {
        // Keep the current fencing token until the scheduled time. A new claimant
        // replaces it atomically after expiry; stale claimants cannot release it.
        runtimeReconciliationLeaseUntil: new Date(Date.now() + retryAfterMs),
    } : {
        runtimeReconciliationLeaseToken: null,
        runtimeReconciliationLeaseUntil: null,
    };
    const failureCount = input.failureCountAction === "increment"
        ? { runtimeReconciliationFailureCount: sql`least(${executions.runtimeReconciliationFailureCount} + 1, 30)` }
        : input.failureCountAction === "reset"
            ? { runtimeReconciliationFailureCount: 0 }
            : {};
    const [released] = await db.update(executions).set({ ...schedule, ...failureCount }).where(and(
        eq(executions.id, input.executionId),
        eq(executions.runtimeReconciliationLeaseToken, input.leaseToken),
    )).returning({ id: executions.id });
    return Boolean(released);
}

export async function deleteExecution(userId: string, executionId: string) {
    const ownershipConditions = [
        eq(executions.id, executionId),
        eq(executions.userId, userId),
        executionWorkflowOwnerMatches(userId),
    ];
    const [deleted] = await db
        .delete(executions)
        .where(and(
            ...ownershipConditions,
            notInArray(executions.status, ["pending", "running"]),
        ))
        .returning();

    if (deleted) return deleted;

    const existing = await db.query.executions.findFirst({
        where: and(...ownershipConditions),
        columns: { id: true, status: true },
    });
    if (existing && (existing.status === "pending" || existing.status === "running")) {
        throw new ExecutionActiveDeletionError(executionId);
    }
    return undefined;
}

export async function deleteExecutionsByWorkflow(userId: string, workflowId: string) {
    const deleted = await db
        .delete(executions)
        .where(and(
            eq(executions.userId, userId),
            eq(executions.workflowId, workflowId),
            executionWorkflowOwnerMatches(userId),
            notInArray(executions.status, ["pending", "running"]),
        ))
        .returning({ id: executions.id });

    return { deletedCount: deleted.length };
}


export async function getExecutionMetrics(userId: string) {
    const [metrics] = await db
        .select({
            total: sql<number>`count(*)`,
            success: sql<number>`count(*) filter (where status = 'success')`,
            failed: sql<number>`count(*) filter (where status = 'failed')`,
            timeout: sql<number>`count(*) filter (where status = 'timeout')`,
            cancelled: sql<number>`count(*) filter (where status = 'cancelled')`,
            pending: sql<number>`count(*) filter (where status = 'pending')`,
            running: sql<number>`count(*) filter (where status = 'running')`,
        })
        .from(executions)
        .where(and(
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ));

    return metrics;
}


export async function getRecentExecutions(userId: string, limit = 20) {
    return await db.query.executions.findMany({
        where: and(
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ),
        orderBy: (exec: { startedAt: any; }, {desc}: any) => [desc(exec.startedAt)],
        limit,
    });
}



        // No status predicate: attach identity to the owned row even when a
        // terminal state won the startup race. Status is intentionally untouched.
, executionLogs, workflows, workflowVersions} from "../schemas/index.js";
import {db} from "../client.js";
import {and, asc, eq, gt, inArray, isNotNull, isNull, lte, notInArray, or} from "drizzle-orm";
import { sql } from "drizzle-orm";
import {workflowRuntimeBroadcast} from "../realtime/workflowBroadcast.js";
import {RuntimeActionType} from "@neuron/shared";

function executionWorkflowOwnerMatches(userId: string) {
    return sql`exists (
        select 1 from ${workflows}
        where ${workflows.id} = ${executions.workflowId}
          and ${workflows.userId} = ${userId}
    )`;
}

type CreateExecutionInput = {
    workflowId: string;
    workflowVersionId?: string;
    userId: string;
};

export class ExecutionOwnershipError extends Error {
    constructor(message = "Workflow not found or unauthorized") {
        super(message);
        this.name = "ExecutionOwnershipError";
    }
}

export class ExecutionStateConflictError extends Error {
    readonly code = "EXECUTION_STATE_CONFLICT";
    constructor(readonly executionId: string, readonly currentStatus: string, attemptedStatus: string) {
        super("Execution " + executionId + " is already in state " + currentStatus + "; cannot transition to " + attemptedStatus);
        this.name = "ExecutionStateConflictError";
    }
}

export class ExecutionActiveDeletionError extends Error {
    readonly code = "EXECUTION_ACTIVE";
    constructor(readonly executionId: string) {
        super("Active executions cannot be deleted. Cancel the runtime execution first.");
        this.name = "ExecutionActiveDeletionError";
    }
}

export class ExecutionLeaseConflictError extends Error {
    readonly code = "EXECUTION_LEASE_CONFLICT";
    constructor(readonly executionId: string) {
        super("Execution " + executionId + " is no longer owned by this reconciliation lease.");
        this.name = "ExecutionLeaseConflictError";
    }
}

export async function createExecution(input: CreateExecutionInput) {
    const execution = await db.transaction(async (tx) => {
        const [workflow] = await tx
            .select({ id: workflows.id })
            .from(workflows)
            .where(and(
                eq(workflows.id, input.workflowId),
                eq(workflows.userId, input.userId),
            ))
            .limit(1);

        if (!workflow) {
            throw new ExecutionOwnershipError();
        }

        if (input.workflowVersionId) {
            const [version] = await tx
                .select({ id: workflowVersions.id })
                .from(workflowVersions)
                .where(and(
                    eq(workflowVersions.id, input.workflowVersionId),
                    eq(workflowVersions.workflowId, input.workflowId),
                ))
                .limit(1);

            if (!version) {
                throw new ExecutionOwnershipError("Workflow version not found or unauthorized");
            }
        }

        const [created] = await tx
            .insert(executions)
            .values({
                workflowId: input.workflowId,
                workflowVersionId: input.workflowVersionId,
                userId: input.userId,
                status: "pending",
            })
            .returning();

        return created;
    });

    // Broadcast only after the ownership check and execution insert have committed.
    const { dispatch } = workflowRuntimeBroadcast(input.workflowId);
    await dispatch(RuntimeActionType.ADD_EXECUTION, { execution });
    return execution;
}

export async function getExecutionsByUser(userId: string) {
    return await db.query.executions.findMany({
        where: and(
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ),
        with: {
            workflow: true,
            logs: {
                where: eq(executionLogs.userId, userId),
            },
        },
        orderBy: (exec: { startedAt: any; }, {desc}: any) => [desc(exec.startedAt)],
    });
}


export async function getExecutionsByWorkflow(userId: string, workflowId: string, limit = 7) {
    return await db.query.executions.findMany({
        where: and(
            eq(executions.userId, userId),
            eq(executions.workflowId, workflowId),
            executionWorkflowOwnerMatches(userId),
        ),
        limit,
        orderBy: (exec: { startedAt: any; }, {desc}: any) => [desc(exec.startedAt)],
    });
}


export async function getExecutionById(userId: string, executionId: string) {
    return await db.query.executions.findFirst({
        where: and(
            eq(executions.id, executionId),
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ),
        with: {
            workflow: true,
            logs: {
                where: eq(executionLogs.userId, userId),
            },
        },
    });
}


export async function updateExecutionStatus(params: {
    executionId: string;
    userId: string;
    status: "pending" | "running" | "success" | "failed" | "timeout" | "cancelled";
    finishedAt?: Date;
    result?: any;
    runtimeProviderStatus?: string;
    runtimeReconciliationLeaseToken?: string;
}, workflowId?: string) {

    // workflowId is optional for this repository operation; only broadcast
    // when a channel can be derived from it.
    const runtimeBroadcast = workflowId
        ? workflowRuntimeBroadcast(workflowId)
        : undefined;

    const ownershipConditions = [
        eq(executions.id, params.executionId),
        eq(executions.userId, params.userId),
        executionWorkflowOwnerMatches(params.userId),
    ];
    if (workflowId) ownershipConditions.push(eq(executions.workflowId, workflowId));

    const leaseCheckTime = new Date();
    const isTerminal = ["success", "failed", "timeout", "cancelled"].includes(params.status);
    const isStarting = params.status === "running";
    const isPending = params.status === "pending";
    const [updated] = await db
        .update(executions)
        .set({
            status: params.status,
            finishedAt: isTerminal ? (params.finishedAt ?? new Date()) : params.finishedAt,
            result: params.result,
            runtimeProviderStatus: params.runtimeProviderStatus,
            ...(isTerminal ? {
                runtimeReconciliationLeaseToken: null,
                runtimeReconciliationLeaseUntil: null,
            } : {}),
        })
        .where(and(
            ...ownershipConditions,
            ...(params.runtimeReconciliationLeaseToken ? [
                eq(executions.runtimeReconciliationLeaseToken, params.runtimeReconciliationLeaseToken),
                gt(executions.runtimeReconciliationLeaseUntil, leaseCheckTime),
            ] : []),
            ...(isTerminal ? [inArray(executions.status, ["pending", "running"])] : []),
            ...(isStarting || isPending ? [eq(executions.status, "pending")] : []),
        ))
        .returning();

    if (!updated) {
        // The UPDATE is the compare-and-set boundary. Read only within the
        // caller ownership scope to distinguish a lost transition race from
        // a genuinely missing or unauthorized execution.
        const existing = await db.query.executions.findFirst({
            where: and(...ownershipConditions),
            columns: { id: true, status: true, runtimeReconciliationLeaseToken: true, runtimeReconciliationLeaseUntil: true },
        });
        if (existing && params.runtimeReconciliationLeaseToken &&
            (existing.runtimeReconciliationLeaseToken !== params.runtimeReconciliationLeaseToken ||
             !existing.runtimeReconciliationLeaseUntil ||
             existing.runtimeReconciliationLeaseUntil <= leaseCheckTime) &&
            (existing.status === "pending" || existing.status === "running")) {
            throw new ExecutionLeaseConflictError(params.executionId);
        }
        if (existing && (isTerminal || isStarting || isPending) && existing.status !== params.status) {
            throw new ExecutionStateConflictError(params.executionId, existing.status, params.status);
        }
        if (existing && params.runtimeReconciliationLeaseToken &&
            existing.runtimeReconciliationLeaseToken !== params.runtimeReconciliationLeaseToken) {
            throw new ExecutionLeaseConflictError(params.executionId);
        }
        throw new Error(`Execution ${params.executionId} not found`);
    }

    if (runtimeBroadcast) {
        await runtimeBroadcast.dispatch(RuntimeActionType.UPDATE_EXECUTION, {
            executionId: updated.id,
            payload: {
                status: params.status,
                finishedAt: updated.finishedAt,
                result: updated.result,
            }
        });
    }

    return updated;
}



export async function attachRuntimeExecutionIdentity(input: {
    executionId: string;
    userId: string;
    workflowId: string;
    providerId: string;
    instanceId: string;
    runtimeExecutionId: string;
    providerStatus: string;
}) {
    const [updated] = await db.update(executions).set({
        runtimeProviderId: input.providerId,
        runtimeInstanceId: input.instanceId,
        runtimeExecutionId: input.runtimeExecutionId,
        runtimeProviderStatus: input.providerStatus,
    }).where(and(
        eq(executions.id, input.executionId),
        eq(executions.userId, input.userId),
        eq(executions.workflowId, input.workflowId),
        executionWorkflowOwnerMatches(input.userId),
        // Provider startup can race with a local cancellation/terminal write.
        // Attach identity to the same owned execution without reopening its state.
        or(
            and(
                isNull(executions.runtimeProviderId),
                isNull(executions.runtimeInstanceId),
                isNull(executions.runtimeExecutionId),
            ),
            and(
                eq(executions.runtimeProviderId, input.providerId),
                eq(executions.runtimeInstanceId, input.instanceId),
                eq(executions.runtimeExecutionId, input.runtimeExecutionId),
            ),
        ),
    )).returning();

    if (updated) return updated;
    const existing = await db.query.executions.findFirst({
        where: and(
            eq(executions.id, input.executionId),
            eq(executions.userId, input.userId),
            eq(executions.workflowId, input.workflowId),
            eq(executions.runtimeProviderId, input.providerId),
            eq(executions.runtimeInstanceId, input.instanceId),
            eq(executions.runtimeExecutionId, input.runtimeExecutionId),
        ),
    });
    if (existing &&
        existing.runtimeProviderId === input.providerId &&
        existing.runtimeInstanceId === input.instanceId &&
        existing.runtimeExecutionId === input.runtimeExecutionId) {
        return existing;
    }
    throw new Error(`Execution ${input.executionId} cannot accept the supplied runtime identity`);
}


export interface ClaimedRuntimeExecution {
    id: string;
    workflowId: string;
    userId: string;
    status: "pending" | "running";
    runtimeProviderId: string;
    runtimeInstanceId: string;
    runtimeExecutionId: string;
    runtimeReconciliationLeaseToken: string;
    runtimeReconciliationFailureCount: number;
}

/**
 * Claims a bounded batch using row locks and SKIP LOCKED. The lease is durable
 * across process restarts; an expired lease can be reclaimed by another worker.
 */
export async function claimRuntimeExecutionsForReconciliation(input: {
    batchSize?: number;
    leaseMs?: number;
    now?: Date;
} = {}): Promise<ClaimedRuntimeExecution[]> {
    const batchSize = input.batchSize ?? 25;
    const leaseMs = input.leaseMs ?? 5 * 60_000;
    const now = input.now ?? new Date();
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 250 ||
        !Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 30 * 60_000 ||
        !Number.isFinite(now.getTime())) {
        throw new RangeError("Runtime reconciliation claim configuration is invalid.");
    }

    return db.transaction(async (tx) => {
        const candidates = await tx.select({
            id: executions.id,
            workflowId: executions.workflowId,
            userId: executions.userId,
            status: executions.status,
            runtimeProviderId: executions.runtimeProviderId,
            runtimeInstanceId: executions.runtimeInstanceId,
            runtimeExecutionId: executions.runtimeExecutionId,
            runtimeReconciliationFailureCount: executions.runtimeReconciliationFailureCount,
        }).from(executions).where(and(
            // Identity may arrive after a terminal transition won locally (for
        // example, cancellation racing with provider.start). Persisting the
        // identity is safe because this update never changes execution status.

            isNotNull(executions.runtimeProviderId),
            isNotNull(executions.runtimeInstanceId),
            isNotNull(executions.runtimeExecutionId),
            or(
                isNull(executions.runtimeReconciliationLeaseUntil),
                lte(executions.runtimeReconciliationLeaseUntil, now),
            ),
        )).orderBy(asc(executions.startedAt)).limit(batchSize).for("update", { skipLocked: true });

        if (candidates.length === 0) return [];
        const leaseToken = randomUUID();
        const leaseUntil = new Date(now.getTime() + leaseMs);
        const claimed = await tx.update(executions).set({
            runtimeReconciliationLeaseToken: leaseToken,
            runtimeReconciliationLeaseUntil: leaseUntil,
        }).where(inArray(executions.id, candidates.map(row => row.id))).returning({
            id: executions.id,
            workflowId: executions.workflowId,
            userId: executions.userId,
            status: executions.status,
            runtimeProviderId: executions.runtimeProviderId,
            runtimeInstanceId: executions.runtimeInstanceId,
            runtimeExecutionId: executions.runtimeExecutionId,
            runtimeReconciliationFailureCount: executions.runtimeReconciliationFailureCount,
        });

        const result: ClaimedRuntimeExecution[] = [];
        for (const row of claimed) {
            if (!row.runtimeProviderId || !row.runtimeInstanceId || !row.runtimeExecutionId ||
                (row.status !== "pending" && row.status !== "running")) {
                continue;
            }
            result.push({
                id: row.id,
                workflowId: row.workflowId,
                userId: row.userId,
                status: row.status,
                runtimeProviderId: row.runtimeProviderId,
                runtimeInstanceId: row.runtimeInstanceId,
                runtimeExecutionId: row.runtimeExecutionId,
                runtimeReconciliationLeaseToken: leaseToken,
                runtimeReconciliationFailureCount: row.runtimeReconciliationFailureCount,
            });
        }
        return result;
    });
}

/** Releases only the lease held by this claimant; stale workers cannot release a newer claim. */
export async function releaseRuntimeExecutionReconciliationLease(input: {
    executionId: string;
    leaseToken: string;
    retryAfterMs?: number;
    failureCountAction?: "increment" | "reset";
}): Promise<boolean> {
    const retryAfterMs = input.retryAfterMs ?? 0;
    if (!Number.isSafeInteger(retryAfterMs) || retryAfterMs < 0 || retryAfterMs > 30 * 60_000) {
        throw new RangeError("Runtime reconciliation retry delay is invalid.");
    }
    const schedule = retryAfterMs > 0 ? {
        // Keep the current fencing token until the scheduled time. A new claimant
        // replaces it atomically after expiry; stale claimants cannot release it.
        runtimeReconciliationLeaseUntil: new Date(Date.now() + retryAfterMs),
    } : {
        runtimeReconciliationLeaseToken: null,
        runtimeReconciliationLeaseUntil: null,
    };
    const failureCount = input.failureCountAction === "increment"
        ? { runtimeReconciliationFailureCount: sql`least(${executions.runtimeReconciliationFailureCount} + 1, 30)` }
        : input.failureCountAction === "reset"
            ? { runtimeReconciliationFailureCount: 0 }
            : {};
    const [released] = await db.update(executions).set({ ...schedule, ...failureCount }).where(and(
        eq(executions.id, input.executionId),
        eq(executions.runtimeReconciliationLeaseToken, input.leaseToken),
    )).returning({ id: executions.id });
    return Boolean(released);
}

export async function deleteExecution(userId: string, executionId: string) {
    const ownershipConditions = [
        eq(executions.id, executionId),
        eq(executions.userId, userId),
        executionWorkflowOwnerMatches(userId),
    ];
    const [deleted] = await db
        .delete(executions)
        .where(and(
            ...ownershipConditions,
            notInArray(executions.status, ["pending", "running"]),
        ))
        .returning();

    if (deleted) return deleted;

    const existing = await db.query.executions.findFirst({
        where: and(...ownershipConditions),
        columns: { id: true, status: true },
    });
    if (existing && (existing.status === "pending" || existing.status === "running")) {
        throw new ExecutionActiveDeletionError(executionId);
    }
    return undefined;
}

export async function deleteExecutionsByWorkflow(userId: string, workflowId: string) {
    const deleted = await db
        .delete(executions)
        .where(and(
            eq(executions.userId, userId),
            eq(executions.workflowId, workflowId),
            executionWorkflowOwnerMatches(userId),
            notInArray(executions.status, ["pending", "running"]),
        ))
        .returning({ id: executions.id });

    return { deletedCount: deleted.length };
}


export async function getExecutionMetrics(userId: string) {
    const [metrics] = await db
        .select({
            total: sql<number>`count(*)`,
            success: sql<number>`count(*) filter (where status = 'success')`,
            failed: sql<number>`count(*) filter (where status = 'failed')`,
            timeout: sql<number>`count(*) filter (where status = 'timeout')`,
            cancelled: sql<number>`count(*) filter (where status = 'cancelled')`,
            pending: sql<number>`count(*) filter (where status = 'pending')`,
            running: sql<number>`count(*) filter (where status = 'running')`,
        })
        .from(executions)
        .where(and(
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ));

    return metrics;
}


export async function getRecentExecutions(userId: string, limit = 20) {
    return await db.query.executions.findMany({
        where: and(
            eq(executions.userId, userId),
            executionWorkflowOwnerMatches(userId),
        ),
        orderBy: (exec: { startedAt: any; }, {desc}: any) => [desc(exec.startedAt)],
        limit,
    });
}




