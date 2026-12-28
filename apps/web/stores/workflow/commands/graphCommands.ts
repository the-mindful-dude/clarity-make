import type { NodeType, WorkflowEdge, WorkflowNode } from '@neuron/shared';

/** Validated command helpers for graph mutations (stable, named actions). */
export interface GraphCommandTarget {
  addNode(node: WorkflowNode): void;
  updateNode(id: string, payload: Record<string, unknown>): void;
  updateNodePosition(id: string, position: { x: number; y: number }): void;
  deleteNode(id: string): void;
  addEdge(edge: WorkflowEdge): void;
  deleteEdge(id: string): void;
  updateEdge(id: string, payload: Partial<WorkflowEdge>): void;
  updateGlobalVars(variables: Record<string, unknown>): void;
  markClean(): void;
}

export function createGraphCommands(target: GraphCommandTarget) {
  return {
    addNode(node: WorkflowNode): boolean {
      if (!node || typeof node.id !== 'string' || node.id.length === 0) return false;
      target.addNode(node);
      return true;
    },
    updateNode(id: string, payload: Record<string, unknown>): boolean {
      if (!id || !payload || typeof payload !== 'object') return false;
      target.updateNode(id, payload);
      return true;
    },
    updateNodePosition(id: string, position: { x: number; y: number }): boolean {
      if (
        !id ||
        !position ||
        !Number.isFinite(position.x) ||
        !Number.isFinite(position.y)
      ) {
        return false;
      }
      target.updateNodePosition(id, position);
      return true;
    },
    deleteNode(id: string): boolean {
      if (!id) return false;
      target.deleteNode(id);
      return true;
    },
    addEdge(edge: WorkflowEdge): boolean {
      if (
        !edge ||
        typeof edge.id !== 'string' ||
        !edge.source ||
        !edge.target
      ) {
        return false;
      }
      target.addEdge(edge);
      return true;
    },
    deleteEdge(id: string): boolean {
      if (!id) return false;
      target.deleteEdge(id);
      return true;
    },
    updateEdge(id: string, payload: Partial<WorkflowEdge>): boolean {
      if (!id || !payload || typeof payload !== 'object') return false;
      target.updateEdge(id, payload);
      return true;
    },
    updateGlobalVars(variables: Record<string, unknown>): boolean {
      if (!variables || typeof variables !== 'object') return false;
      target.updateGlobalVars(variables);
      return true;
    },
    markClean(): void {
      target.markClean();
    },
  };
}

export interface TemplateInsert {
  type: NodeType;
  template: { defaultConfig: WorkflowNode['config'] };
}

/**
 * Adds a node from a template and, when a source node is supplied, the
 * connecting edge. Ids are injected so the command is deterministic in tests.
 */
export interface TemplateInsertTarget {
  addNode(node: WorkflowNode): void;
  addEdge(edge: WorkflowEdge): void;
}

/**
 * Adds a node from a template and, when a source node is supplied, the
 * connecting edge. Ids are injected so the command is deterministic in tests.
 * Both IDs are allocated before writing so a failed edge ID cannot leave an
 * orphaned node in the graph.
 */
export function insertTemplateNode(
  target: TemplateInsertTarget,
  insert: TemplateInsert,
  connectingNode: { id: string; position: { x: number; y: number } } | undefined,
  idFactory: () => string,
  sourceHandle: string | null = null,
  dropPosition?: { x: number; y: number }
): { nodeId: string; edgeId: string | null } | null {
  if (!insert?.type || !insert.template?.defaultConfig) return null;
  if (connectingNode && !connectingNode.id) return null;
  if (dropPosition && (!Number.isFinite(dropPosition.x) || !Number.isFinite(dropPosition.y))) {
    return null;
  }

  const nodeId = idFactory();
  if (!nodeId) return null;

  const edgeId = connectingNode ? idFactory() : null;
  if (connectingNode && !edgeId) return null;

  const position = dropPosition
    ? { x: dropPosition.x, y: dropPosition.y }
    : connectingNode
      ? { x: connectingNode.position.x + 350, y: connectingNode.position.y + 250 }
      : { x: 200, y: 300 };

  // Template metadata and defaultConfig are independently typed in the node catalog;
  // the runtime catalog pairs each NodeType with its matching config schema.
  const node = {
    id: nodeId,
    type: insert.type,
    position,
    config: insert.template.defaultConfig,
  } as WorkflowNode;

  const edge: WorkflowEdge | null = connectingNode
    ? {
        id: edgeId!,
        source: connectingNode.id,
        target: nodeId,
        sourceHandle: sourceHandle ?? undefined,
        targetHandle: nodeId,
      }
    : null;

  target.addNode(node);
  if (edge) target.addEdge(edge);

  return { nodeId, edgeId };
}
