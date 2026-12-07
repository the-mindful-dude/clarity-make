import { describe, expect, it, vi } from 'vitest';
import { createRealtimeStoreDispatchers } from '../commands/realtimeDispatch';
import { mapRealtimeEnvelope, subscribeToWorkflowRealtime } from '../adapters/workflowRealtime';
import { graphStore } from '../graphStore';
import { runtimeStore } from '../runtimeStore';
import { createInitialGraphState } from '../transitions/graph';
import { createInitialRuntimeState } from '../transitions/runtime';

describe('realtime adapter/dispatch', () => {
  it('preserves payload shape and arbitrary action types', () => {
    const payload = { type: 'CUSTOM_EVENT', nodeId: 'n1', nested: { ok: true } };
    expect(mapRealtimeEnvelope(payload)).toEqual(payload);
    expect(mapRealtimeEnvelope(payload)).not.toBe(payload);
  });

  it('subscribes through the application realtime contract and releases both listeners', () => {
    const unsubscribeWorkflow = vi.fn();
    const unsubscribeRuntime = vi.fn();
    const subscribeBroadcast = vi.fn()
      .mockReturnValueOnce(unsubscribeWorkflow)
      .mockReturnValueOnce(unsubscribeRuntime);
    const subscriber = { subscribeBroadcast };

    const cleanup = subscribeToWorkflowRealtime(subscriber, 'wf-1', {
      onWorkflowAction: vi.fn(),
      onRuntimeAction: vi.fn(),
    });

    expect(subscribeBroadcast).toHaveBeenNthCalledWith(
      1,
      'workflow_wf-1',
      'workflow_action',
      expect.any(Function),
    );
    expect(subscribeBroadcast).toHaveBeenNthCalledWith(
      2,
      'workflow_wf-1',
      'workflow_runtime_action',
      expect.any(Function),
    );
    cleanup();
    expect(unsubscribeWorkflow).toHaveBeenCalledOnce();
    expect(unsubscribeRuntime).toHaveBeenCalledOnce();
  });

  it('routes node visuals to runtime store and ignores unknown types safely', () => {
    graphStore.setState(createInitialGraphState());
    runtimeStore.setState(createInitialRuntimeState());

    const dispatchers = createRealtimeStoreDispatchers();
    dispatchers.onWorkflowAction({ type: 'NODE_EXECUTION_START', nodeId: 'n1' });
    dispatchers.onRuntimeAction({
      type: 'SET_EDGE_ACTIVE',
      edgeId: 'e1',
      isActive: true,
    });
    dispatchers.onWorkflowAction({ type: 'TOTALLY_UNKNOWN', foo: 'bar' });

    expect(runtimeStore.getState().nodeStatus.n1).toBe('running');
    expect(runtimeStore.getState().activeEdges.e1).toBe(true);
    expect(graphStore.getState().isDirty).toBe(false);
  });
});
