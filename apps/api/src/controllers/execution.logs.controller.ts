
import {
    createExecutionLog,
    updateExecutionLog,
    getExecutionLogsByExecutionId,
    deleteExecutionLogsByExecutionId,
} from "@neuron/db";
import {
    isJsonValue,
    requireInternalRuntimeCaller,
} from "./execution.controller";

/**
 * Create execution log (usually internal, but exposed if needed)
 */
export async function createExecutionLogController(req: any, res: any) {
    try {
        if (!requireInternalRuntimeCaller(req.user, res)) return;

        const userId = req.user.id;

        const {
            executionId,
            workflowId,
            nodeId,
            nodeType,
            nodeLabel,
            input,
            order,
        } = req.body;

        const requiredStrings = [executionId, workflowId, nodeId, nodeType, nodeLabel];
        if (requiredStrings.some((value) => typeof value !== "string" || value.length === 0)) {
            return res.status(400).json({ message: "Missing required fields" });
        }

        if (input !== undefined && input !== null && (
            typeof input !== "object" || Array.isArray(input) || !isJsonValue(input)
        )) {
            return res.status(400).json({ message: "Invalid input" });
        }

        if (order !== undefined && (!Number.isInteger(order) || order < 0)) {
            return res.status(400).json({ message: "Invalid order" });
        }

        const log = await createExecutionLog({
            executionId,
            workflowId,
            userId,
            nodeId,
            nodeType,
            nodeLabel,
            status: "running",
            input: input ?? {},
            startedAt: new Date(),
            order: order ?? 0,
        });

        return res.status(201).json(log);
    } catch (err) {
        if (err instanceof Error && err.message === "Execution not found or unauthorized") {
            return res.status(404).json({ message: err.message });
        }
        return res.status(500).json({ message: "Failed to create execution log" });
    }
}

const EXECUTION_LOG_STATUSES = ["pending", "running", "success", "error"] as const;
// execution_logs.duration_ms is a Postgres integer; larger values overflow on insert/update.
const MAX_DURATION_MS = 2_147_483_647;

function isExecutionLogStatus(value: unknown): value is (typeof EXECUTION_LOG_STATUSES)[number] {
    return EXECUTION_LOG_STATUSES.some((status) => status === value);
}

/**
 * Update execution log (mark success/error)
 */
export async function updateExecutionLogController(req: any, res: any) {
    try {
        if (!requireInternalRuntimeCaller(req.user, res)) return;

        const userId = req.user.id;
        const { logId } = req.params;

        if (typeof logId !== "string" || logId.length === 0) {
            return res.status(400).json({ message: "Missing or invalid logId" });
        }

        const { status, output, error, finishedAt, durationMs, result } = req.body ?? {};

        if (!isExecutionLogStatus(status)) {
            return res.status(400).json({ message: "Invalid status" });
        }

        if (error !== undefined && error !== null && typeof error !== "string") {
            return res.status(400).json({ message: "Invalid error" });
        }

        // The log table stores JSON results in `output`; accept `result` as an
        // equivalent key so an internal caller cannot bypass validation with it.
        if (output !== undefined && !isJsonValue(output)) {
            return res.status(400).json({ message: "Invalid output" });
        }
        if (result !== undefined && !isJsonValue(result)) {
            return res.status(400).json({ message: "Invalid result" });
        }

        let parsedFinishedAt: Date;
        if (finishedAt === undefined || finishedAt === null) {
            parsedFinishedAt = new Date();
        } else {
            if (typeof finishedAt !== "string" && typeof finishedAt !== "number"
                && !(finishedAt instanceof Date)) {
                return res.status(400).json({ message: "Invalid finishedAt" });
            }
            parsedFinishedAt = finishedAt instanceof Date ? finishedAt : new Date(finishedAt);
            if (Number.isNaN(parsedFinishedAt.getTime())) {
                return res.status(400).json({ message: "Invalid finishedAt" });
            }
        }

        if (durationMs !== undefined && durationMs !== null
            && (!Number.isInteger(durationMs) || durationMs < 0 || durationMs > MAX_DURATION_MS)) {
            return res.status(400).json({ message: "Invalid durationMs" });
        }

        const updated = await updateExecutionLog(logId, {
            status,
            output: output === undefined ? result : output,
            error,
            finishedAt: parsedFinishedAt,
            durationMs,
        }, userId);

        if (!updated) {
            return res.status(404).json({ message: "Execution log not found" });
        }

        return res.status(200).json(updated);
    } catch (err) {
        return res.status(500).json({ message: "Failed to update execution log" });
    }
}

/**
 * Get logs for a specific execution (MAIN ONE YOU NEED)
 */
export async function getExecutionLogsController(req: any, res: any) {
    try {
        const userId = req.user.id;
        const { executionId } = req.params;

        if (!executionId) {
            return res.status(400).json({ message: "Execution ID is required" });
        }

        const logs = await getExecutionLogsByExecutionId(userId, executionId);

        return res.status(200).json(logs);
    } catch (err) {
        return res.status(500).json({ message: "Failed to fetch execution logs" });
    }
}

/**
 * Delete logs for an execution (cleanup)
 */
export async function deleteExecutionLogsController(req: any, res: any) {
    try {
        const userId = req.user.id;
        const { executionId } = req.params;

        if (!executionId) {
            return res.status(400).json({ message: "Execution ID is required" });
        }

        const deleted = await deleteExecutionLogsByExecutionId(userId, executionId);

        if (!deleted || deleted.length === 0) {
            return res.status(404).json({ message: "Execution log not found" });
        }

        return res.status(200).json({ message: "Execution logs deleted" });
    } catch (err) {
        return res.status(500).json({ message: "Failed to delete execution logs" });
    }
}