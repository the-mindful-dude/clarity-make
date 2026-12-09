import type { RealtimeTransport } from "@repo/core";

function createPayload(type: string, payload: object): Readonly<Record<string, unknown>> {
  return Object.assign({ type }, payload) as Readonly<Record<string, unknown>>;
}

async function dispatchWorkflowBroadcast(
  transport: RealtimeTransport,
  runId: string,
  event: string,
  type: string,
  payload: object,
): Promise<void> {
  const result = await transport.publish({
    channel: `workflow_${runId}`,
    event,
    payload: createPayload(type, payload),
  });

  if (!result.ok) {
    throw new Error("Unable to publish workflow realtime event.");
  }
}

export const workflowBroadcast = (transport: RealtimeTransport, runId: string) => ({
  dispatch: (type: string, payload: object) =>
    dispatchWorkflowBroadcast(transport, runId, "workflow_action", type, payload),
});

export const workflowRuntimeBroadcast = (transport: RealtimeTransport, runId: string) => ({
  dispatch: (type: string, payload: object) =>
    dispatchWorkflowBroadcast(transport, runId, "workflow_runtime_action", type, payload),
});
