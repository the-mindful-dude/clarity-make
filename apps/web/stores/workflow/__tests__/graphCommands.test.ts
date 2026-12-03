import { describe, expect, it, vi } from 'vitest';
import type { NodeType, WorkflowEdge, WorkflowNode } from '@neuron/shared';
import { insertTemplateNode } from '../commands/graphCommands';

const template = {
  type: 'Utility.Debug' as NodeType,
  template: {
    defaultConfig: { meta: { label: 'Debug' } } as WorkflowNode['config'],
  },
};

describe('insertTemplateNode', () => {
  it('inserts a node and a connecting edge through the graph target', () => {
    const addNode = vi.fn<(node: WorkflowNode) => void>();
    const addEdge = vi.fn<(edge: WorkflowEdge) => void>();
    const ids = ['node-new', 'edge-new'];

    const result = insertTemplateNode(
      { addNode, addEdge },
      template,
      { id: 'node-source', position: { x: 10, y: 20 } },
      () => ids.shift() ?? '',
      'output'
    );

    expect(result).toEqual({ nodeId: 'node-new', edgeId: 'edge-new' });
    expect(addNode).toHaveBeenCalledWith({
      id: 'node-new',
      type: 'Utility.Debug',
      position: { x: 360, y: 270 },
      config: template.template.defaultConfig,
    });
    expect(addEdge).toHaveBeenCalledWith({
      id: 'edge-new',
      source: 'node-source',
      target: 'node-new',
      sourceHandle: 'output',
      targetHandle: 'node-new',
      type: 'default',
    });
  });

  it('does not insert a partial node when the edge ID cannot be allocated', () => {
    const addNode = vi.fn<(node: WorkflowNode) => void>();
    const addEdge = vi.fn<(edge: WorkflowEdge) => void>();
    const ids = ['node-new', ''];

    const result = insertTemplateNode(
      { addNode, addEdge },
      template,
      { id: 'node-source', position: { x: 0, y: 0 } },
      () => ids.shift() ?? ''
    );

    expect(result).toBeNull();
    expect(addNode).not.toHaveBeenCalled();
    expect(addEdge).not.toHaveBeenCalled();
  });

  it('inserts an unconnected node at the default canvas position', () => {
    const addNode = vi.fn<(node: WorkflowNode) => void>();
    const addEdge = vi.fn<(edge: WorkflowEdge) => void>();

    const result = insertTemplateNode(
      { addNode, addEdge },
      template,
      undefined,
      () => 'node-new'
    );

    expect(result).toEqual({ nodeId: 'node-new', edgeId: null });
    expect(addNode).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'node-new', position: { x: 200, y: 300 } })
    );
    expect(addEdge).not.toHaveBeenCalled();
  });
});
