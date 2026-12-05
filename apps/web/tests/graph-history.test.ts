import { beforeEach, describe, expect, it } from 'vitest';
import type { WorkflowNode } from '@neuron/shared';
import { graphStore } from '@/stores/workflow/graphStore';

describe('workflow graph history', () => {
  beforeEach(() => {
    graphStore.getState().resetGraph();
  });

  it('undoes and redoes graph mutations without changing node identity', () => {
    const node = {
      id: 'node-1',
      type: 'Trigger.Manual',
      position: { x: 80, y: 80 },
      config: {},
    } as WorkflowNode;

    graphStore.getState().addNode(node);
    expect(graphStore.getState().graph.nodes['node-1']).toBeDefined();
    expect(graphStore.getState().canUndo).toBe(true);

    graphStore.getState().undo();
    expect(graphStore.getState().graph.nodes['node-1']).toBeUndefined();
    expect(graphStore.getState().canRedo).toBe(true);

    graphStore.getState().redo();
    expect(graphStore.getState().graph.nodes['node-1']).toBeDefined();
    expect(graphStore.getState().canRedo).toBe(false);
  });

  it('clears history when a different workflow graph is loaded', () => {
    graphStore.getState().addNode({
      id: 'node-1',
      type: 'Trigger.Manual',
      position: { x: 0, y: 0 },
      config: {},
    } as WorkflowNode);

    graphStore.getState().setGraph({ nodes: {}, edges: {} } as never);

    expect(graphStore.getState().canUndo).toBe(false);
    expect(graphStore.getState().canRedo).toBe(false);
    expect(graphStore.getState().undoStack).toHaveLength(0);
  });

  it('keeps history bounded to one hundred snapshots', () => {
    for (let index = 0; index < 105; index += 1) {
      graphStore.getState().addNode({
        id: `node-${index}`,
        type: 'Trigger.Manual',
        position: { x: index, y: index },
        config: {},
      } as WorkflowNode);
    }

    expect(graphStore.getState().undoStack).toHaveLength(100);
  });
});
