import { Request, Response } from "express";
import {logger} from "@neuron/shared";
import {reconcileRuntimeExecution} from "../application/runtime-execution-reconciliation.service.js";
import {cancelRuntimeExecution} from "../application/runtime-execution-cancellation.service.js";
import {createConfiguredWorkflowRuntimeResolver} from "../runtime/workflow-runtime.js";

const workflowRuntimeResolver = createConfiguredWorkflowRuntimeResolver();

import {
    createExecution,
    ExecutionActiveDeletionError,
    ExecutionLeaseConflictError,
    ExecutionStateConflictError,
    getExecutionsByUser,
    getExecutionsByWorkflow,
    getExecutionById,
    updateExecutionStatus,
    deleteExecution,
    deleteExecutionsByWorkflow,
    getExecutionMetrics,
    getRecentExecutions,
} from "@neuron/db";

export type AuthRequest = Request & {
    user: {
        id: string;
        role?: string;
        app_metadata?: { role?: string };
    };
    params: {
        executionId?: string;
        workflowId?: string;
    }
};

export const INTERNAL_RUNTIME_ROLE = "internal_runtime";

const EXECUTION_STATUSES = ["pending", "running", "success", "failed", "timeout", "cancelled"] as const;
type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

function isExecutionStatus(value: unknown): value is ExecutionStatus {
    return EXECUTION_STATUSES.some((status) => status === value);
}

/**
 * Only claims on the authenticated Supabase user can grant telemetry mutation.
 * Request headers and body fields are client-controlled and are never consulted.
 */
export function hasInternalRuntimeRole(user: unknown): boolean {
    if (!user || typeof user !== "object") return false;
    const claims = user as { role?: unknown; app_metadata?: { role?: unknown } };
    return claims.role === INTERNAL_RUNTIME_ROLE
        || claims.app_metadata?.role === INTERNAL_RUNTIME_ROLE;
}

export function requireInternalRuntimeCaller(user: unknown, res: Response): boolean {
    const id = (user as { id?: unknown } | null | undefined)?.id;
    if (typeof id !== "string" || id.length === 0) {
        res.status(401).json({ message: "Authentication required" });
        return false;
    }
    if (!hasInternalRuntimeRole(user)) {
        res.status(403).json({ message: "Internal runtime role required" });
        return false;
    }
    return true;
}

export function isJsonValue(value: unknown): boolean {
    if (value === null || typeof value === "string" || typeof value === "boolean") return true;
    if (typeof value === "number") return Number.isFinite(value);
    if (typeof value !== "object") return false;
    try {
        JSON.stringify(value);
        return true;
    } catch {
        return false;
    }
}



export function executionConflictResponse(err: unknown): { status: 409; body: { message: string; code: string } } | undefined {
    if (err instanceof ExecutionActiveDeletionError) {
        return { status: 409, body: { message: err.message, code: "EXECUTION_ACTIVE" } };
    }
    if (err instanceof ExecutionStateConflictError) {
        return { status: 409, body: { message: err.message, code: "EXECUTION_STATE_CONFLICT" } };
    }
    if (err instanceof ExecutionLeaseConflictError) {
        return { status: 409, body: { message: err.message, code: "EXECUTION_LEASE_LOST" } };
    }
    return undefined;
}

function handleError(res: Response, err: unknown, message: string) {
    logger.error("ExecutionController", message, err);
    return res.status(500).json({
        message,
    });
}

export async function createExecutionController(req: AuthRequest, res: Response) {
    try {
        const userId = req.user.id;
        const { workflowId, workflowVersionId } = req.body;

        if (!workflowId || !workflowVersionId) {
            return res.status(400).json({ message: "Missing required fields" });
        }

        const execution = await createExecution({
            workflowId,
            workflowVersionId,
            userId,
        });

        return res.status(201).json(execution);
    } catch (err) {
        if (err instanceof Error && err.name === "ExecutionOwnershipError") {
            return res.status(404).json({ message: err.message });
        }
        return handleError(res, err, "Failed to create execution");
    }
}

export async function getExecutionsController(req: AuthRequest, res: Response) {
    try {
        const userId = req.user.id;

        const executions = await getExecutionsByUser(userId);

        return res.status(200).json(executions);
    } catch (err) {
        return handleError(res, err, "Failed to fetch executions");
    }
}

export async function getExecutionsByWorkflowController(
    req: AuthRequest,
    res: Response
) {
    try {
        logger.debug("ExecutionController", "fetching executions...");
        const userId = req.user.id;
        const { workflowId } = req.params;

        if (!workflowId) {
            return res.status(400).json({ message: "Missing workflowId" });
        }

        const executions = await getExecutionsByWorkflow(userId, workflowId);

        logger.debug("ExecutionController", "Fetched workflow executions", {
            workflowId,
            count: executions?.length ?? 0,
        });
        return res.status(200).json(executions);
    } catch (err) {
        return handleError(res, err, "Failed to fetch workflow executions");
    }
}

export async function getExecutionByIdController(req: AuthRequest, res: Response) {
    try {
        const userId = req.user.id;
        const { executionId } = req.params;

        if (!executionId) {
            return res.status(400).json({ message: "Missing executionId" });
        }

        const execution = await getExecutionById(userId, executionId);

        if (!execution) {
            return res.status(404).json({ message: "Execution not found" });
        }

        if (execution.runtimeProviderId && execution.runtimeInstanceId && execution.runtimeExecutionId) {
            const reconciled = await reconcileRuntimeExecution(execution, {
                runtimeResolver: workflowRuntimeResolver,
                updateExecutionStatus: async (input, workflowId) => {
                    const updated = await updateExecutionStatus(input, workflowId);
                    return {
                        result: updated.result,
                        ...(updated.finishedAt instanceof Date ? { finishedAt: updated.finishedAt } : {}),
                    };
                },
            });
            if (reconciled.ok) {
                return res.status(200).json({
                    ...execution,
                    status: reconciled.value.status,
                    result: reconciled.value.result,
                    ...(reconciled.value.completedAt ? { finishedAt: new Date(reconciled.value.completedAt) } : {}),
                    runtimeProviderStatus: reconciled.value.providerStatus,
                });
            }
            logger.warn("ExecutionController", "Provider execution reconciliation unavailable", {
                executionId,
                code: reconciled.error.code,
            });
            return res.status(200).json({
                ...execution,
                runtimeReconciliation: { status: "unavailable", code: reconciled.error.code },
            });
        }

        return res.status(200).json(execution);
    } catch (err) {
        return handleError(res, err, "Failed to fetch execution");
    }
}

export async function cancelExecutionController(req: AuthRequest, res: Response) {
    try {
        const { executionId } = req.params;
        if (typeof executionId !== "string" || executionId.length === 0) {
            return res.status(400).json({ message: "Missing executionId" });
        }
        const body = req.body ?? {};
        if (body.reason !== undefined &&
            (typeof body.reason !== "string" || body.reason.trim().length === 0 || body.reason.length > 500)) {
            return res.status(400).json({ message: "reason must be a non-empty string of at most 500 characters" });
        }

        const outcome = await cancelRuntimeExecution({
            executionId,
            userId: req.user.id,
            ...(body.reason ? { reason: body.reason.trim() } : {}),
        }, {
            getExecutionById,
            runtimeResolver: workflowRuntimeResolver,
            updateExecutionStatus: async (input, workflowId) => updateExecutionStatus(input, workflowId),
        });
        if (!outcome.ok) {
            return res.status(outcome.status).json({ message: outcome.message, code: outcome.code });
        }
        return res.status(outcome.status).json(outcome.body);
    } catch (err) {
        return handleError(res, err, "Failed to cancel execution");
    }
}

export async function updateExecutionStatusController(
    req: AuthRequest,
    res: Response
) {
    try {
        if (!requireInternalRuntimeCaller(req.user, res)) return;

        const userId = req.user.id;
        const { executionId } = req.params;
        const { status, finishedAt, result } = req.body;

        if (typeof executionId !== "string" || executionId.length === 0 || !isExecutionStatus(status)) {
            return res.status(400).json({ message: "Missing or invalid required fields" });
        }

        let parsedFinishedAt: Date | undefined;
        if (finishedAt !== undefined && finishedAt !== null) {
            if (typeof finishedAt !== "string" && typeof finishedAt !== "number" && !(finishedAt instanceof Date)) {
                return res.status(400).json({ message: "Invalid finishedAt" });
            }
            const candidate = finishedAt instanceof Date ? finishedAt : new Date(finishedAt);
            if (Number.isNaN(candidate.getTime())) {
                return res.status(400).json({ message: "Invalid finishedAt" });
            }
            parsedFinishedAt = candidate;
        }

        if (result !== undefined && !isJsonValue(result)) {
            return res.status(400).json({ message: "Invalid result" });
        }

        const updated = await updateExecutionStatus({
            executionId,
            userId,
            status,
            finishedAt: parsedFinishedAt,
            result,
        });

        if (!updated) {
            return res.status(404).json({ message: "Execution not found" });
        }

        return res.status(200).json(updated);
    } catch (err) {
        const conflict = executionConflictResponse(err);
        if (conflict) return res.status(conflict.status).json(conflict.body);
        return handleError(res, err, "Failed to update execution");
    }
}

export async function deleteExecutionController(req: AuthRequest, res: Response) {
    try {
        const userId = req.user.id;
        const { executionId } = req.params;

        if (!executionId) {
            return res.status(400).json({ message: "Missing executionId" });
        }

        const deleted = await deleteExecution(userId, executionId);

        if (!deleted) {
            return res.status(404).json({ message: "Execution not found" });
        }

        return res.status(200).json({ message: "Execution deleted" });
    } catch (err) {
        const conflict = executionConflictResponse(err);
        if (conflict) return res.status(conflict.status).json(conflict.body);
        return handleError(res, err, "Failed to delete execution");
    }
}

export async function deleteExecutionsByWorkflowController(
    req: AuthRequest,
    res: Response
) {
    try {
        const userId = req.user.id;
        const { workflowId } = req.params as any;

        if (!workflowId) {
            return res.status(400).json({ message: "Missing workflowId" });
        }

        const deleted = await deleteExecutionsByWorkflow(userId, workflowId);

        return res.status(200).json({ message: "Terminal executions deleted", ...deleted });
    } catch (err) {
        return handleError(res, err, "Failed to delete executions");
    }
}

export async function getExecutionMetricsController(
    req: AuthRequest,
    res: Response
) {
    try {
        const userId = req.user.id;

        const metrics = await getExecutionMetrics(userId);

        return res.status(200).json(metrics);
    } catch (err) {
        return handleError(res, err, "Failed to fetch metrics");
    }
}

export async function getRecentExecutionsController(
    req: AuthRequest,
    res: Response
) {
    try {
        const userId = req.user.id;
        const limit = Number(req.query.limit) || 20;

        const executions = await getRecentExecutions(userId, limit);

        return res.status(200).json(executions);
    } catch (err) {
        return handleError(res, err, "Failed to fetch recent executions");
    }
}