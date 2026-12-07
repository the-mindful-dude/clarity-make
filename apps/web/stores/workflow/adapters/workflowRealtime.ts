import {
  REALTIME_CHANNEL_PREFIX,
  WORKFLOW_ACTION_EVENT,
  WORKFLOW_RUNTIME_ACTION_EVENT,
} from '../constants';
import type { ActionEnvelope } from '../types';

/**
 * Realtime adapter. It forwards arbitrary string action types without
 * reshaping the payload, and owns the frozen channel/event wire strings.
 */

export function mapRealtimeEnvelope<T extends ActionEnvelope>(payload: T): T {
  return { type: payload.type, ...payload };
}

export interface RealtimeHandlers {
  onWorkflowAction: (envelope: ActionEnvelope) => void;
  onRuntimeAction: (envelope: ActionEnvelope) => void;
}

export function createRealtimeDispatchAdapter(handlers: RealtimeHandlers): RealtimeHandlers {
  return {
    onWorkflowAction: (payload) =>
      handlers.onWorkflowAction(mapRealtimeEnvelope(payload)),
    onRuntimeAction: (payload) =>
      handlers.onRuntimeAction(mapRealtimeEnvelope(payload)),
  };
}

export interface RealtimeSubscriberLike {
  subscribeBroadcast(
    channel: string,
    event: string,
    handler: (payload: Readonly<Record<string, unknown>>) => void,
  ): () => void;
}

/** Subscribes through the application-owned realtime contract. */
export function subscribeToWorkflowRealtime(
  subscriber: RealtimeSubscriberLike,
  runId: string,
  handlers: RealtimeHandlers,
): () => void {
  const channel = `${REALTIME_CHANNEL_PREFIX}${runId}`;
  const unsubscribeWorkflow = subscriber.subscribeBroadcast(
    channel,
    WORKFLOW_ACTION_EVENT,
    (payload) => handlers.onWorkflowAction(mapRealtimeEnvelope(payload as ActionEnvelope)),
  );
  const unsubscribeRuntime = subscriber.subscribeBroadcast(
    channel,
    WORKFLOW_RUNTIME_ACTION_EVENT,
    (payload) => handlers.onRuntimeAction(mapRealtimeEnvelope(payload as ActionEnvelope)),
  );

  return () => {
    unsubscribeWorkflow();
    unsubscribeRuntime();
  };
}
