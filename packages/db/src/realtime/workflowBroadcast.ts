import { supabaseRealtimeTransport } from "@repo/core/server";

function createPayload(type: string, payload: object): Readonly<Record<string, unknown>> {
    return Object.assign({ type }, payload);
}

async function dispatchWorkflowBroadcast(
    runId: string,
    event: string,
    type: string,
    payload: object,
): Promise<void> {
    const result = await supabaseRealtimeTransport.publish({
        channel: `workflow_${runId}`,
        event,
        payload: createPayload(type, payload),
    });

    if (!result.ok) {
        throw new Error("Unable to publish workflow realtime event.");
    }
}

export const workflowBroadcast = (runId: string) => ({
    dispatch: (type: string, payload: object) =>
        dispatchWorkflowBroadcast(runId, "workflow_action", type, payload),
});

export const workflowRuntimeBroadcast = (runId: string) => ({
    dispatch: (type: string, payload: object) =>
        dispatchWorkflowBroadcast(runId, "workflow_runtime_action", type, payload),
});
