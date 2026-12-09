import { createExecutionLog, updateExecutionLog } from "@repo/db";
import { workflowRuntimeBroadcast } from "@repo/application/api";
import {RuntimeActionType, logger} from "@repo/shared";
import { realtimeTransport } from "../../adapters/realtime-transport.js";

const executionOrderMap = new Map<string, number>();

export async function logNodeExecutionStart({
                                                runId,
                                                nodeId,
                                                input,
                                                userId,
    workflowId,
    nodeLabel = "",
    nodeType
                                            }: {
    runId: string;
    nodeId: string;
    input: any;
    userId: string;
    nodeType: string;
    workflowId: string;
    nodeLabel: string;
}) {
    // Track execution order per run
    const currentOrder = executionOrderMap.get(runId) || 0;
    executionOrderMap.set(runId, currentOrder + 1);

    try {
        const { dispatch } = workflowRuntimeBroadcast(realtimeTransport, workflowId);

        const log = await createExecutionLog({
            executionId: runId,
            userId,
            nodeId,
            status: "running",
            input,
            output: null,
            error: null,
            durationMs: null,
            order: currentOrder,
            startedAt: new Date(),
            finishedAt: null,
            workflowId,
            nodeType,
            nodeLabel
        });


        await dispatch(RuntimeActionType.ADD_LOG, {
            payload: log
        });

        await dispatch(RuntimeActionType.SET_NODE_STATUS, {
            nodeId: nodeId,
            status: "running"
        });

        return log!.id;
    }catch (e) {
        logger.error("ExecutionLogger", "Failed to record node execution start", e, {
            runId,
            nodeId,
            workflowId,
        });
        throw e;
    }
}

export async function logNodeExecutionEnd({
                                              logId,
                                              output,
                                              error,
                                              duration,
                                              userId,
                                          }: {
    logId: string;
    output?: any;
    error?: string;
    duration: number;
    userId: string;
}, workflowId: string, nodeId?: string) {

    try {
        const payload = {
            status: error ? "error" : "success",
            output: output ?? null,
            error: error ?? null,
            durationMs: Math.round(duration),
            finishedAt: new Date()
        } as any;

        // Persist with the same owner/workflow context before publishing any
        // realtime event, so an unauthorized update cannot emit a forged event.
        const updated = await updateExecutionLog(logId, payload, userId, workflowId);
        if (!updated) {
            throw new Error("Execution log not found or unauthorized");
        }

        const { dispatch } = workflowRuntimeBroadcast(realtimeTransport, workflowId);

        await dispatch(RuntimeActionType.ADD_LOG, {
            id: logId,
            payload
        });

        await dispatch(RuntimeActionType.SET_NODE_STATUS, {
            nodeId,
            status: error ? "error" : "success"
        });

        return updated;

    } catch (e) {
        logger.error("ExecutionLogger", "Failed to record node execution end", e, {
            logId,
            workflowId,
            nodeId,
        });
        throw e;
    }
}
