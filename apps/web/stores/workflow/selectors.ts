import type {
  GlobalVariable,
  NodeType,
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
} from '@neuron/shared';
import type {
  GraphState,
  NodeStatus,
  RuntimeState,
  SessionState,
  UIState,
  WorkflowExecution,
  WorkflowExecutionLog,
} from './types';

/**
 * Pure selectors. All functions are referentially stable module exports so
 * they can be reused directly with Zustand's hook API (which memoizes the
 * selector reference).
 */

export const selectNodeStatus =
  (nodeId: string) =>
  (state: RuntimeState): NodeStatus =>
    state.nodeStatus[nodeId] ?? 'idle';

export const selectNodeError =
  (nodeId: string) =>
  (state: RuntimeState): string | undefined =>
    state.nodeErrors?.[nodeId];

export const selectNodeOutput =
  (nodeId: string) =>
  (state: RuntimeState): unknown =>
    state.nodeOutputs?.[nodeId];

export const selectActiveEdges = (state: RuntimeState): Record<string, boolean> =>
  state.activeEdges;

export const selectRuntimeLogs = (state: RuntimeState): WorkflowExecutionLog[] =>
  Object.values(state.logs);

export const selectExecutions = (state: RuntimeState): WorkflowExecution[] =>
  Object.values(state.executions);

export const selectIsDirty = (state: GraphState): boolean => state.isDirty;

export const selectGlobalVariables = (
  state: GraphState
): Record<string, GlobalVariable> => state.globalVariables;

export const selectGraph = (state: GraphState): WorkflowDefinition => state.graph;

export const selectUiFlags = (state: UIState) => ({
  activeLeftPanel: state.activeLeftPanel,
  activeRightPanel: state.activeRightPanel,
  selectedNodeId: state.selectedNodeId,
  selectedHandle: state.selectedHandle,
  isDeployWorkflowDialogOpen: state.isDeployWorkflowDialogOpen,
});

export const selectSessionFlags = (state: SessionState) => ({
  bootstrapStatus: state.bootstrapStatus,
  isWorkflowLoading: state.isWorkflowLoading,
  isWorkflowSaving: state.isWorkflowSaving,
  saveStatus: state.saveStatus,
  retryCount: state.retryCount,
  isRunning: state.isRunning,
  isDeploying: state.isDeploying,
  isLogsLoading: state.isLogsLoading,
  lastError: state.lastError,
});

/** Plain selected-node view: identity plus domain fields, no framework type. */
export interface SelectedNodeView {
  id: string;
  type: NodeType;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

/** One data-shaping path keeps the selected view aligned with the canvas node. */
function toNodeViewData(node: WorkflowNode): Record<string, unknown> {
  return {
    ...(node.config as unknown as Record<string, unknown>),
    label: node.type,
  };
}

/**
 * Derives the current selection from graphStore plus uiStore's `selectedNodeId`.
 * Returns null for an unset or unknown id; callers never store a node object.
 */
export function selectSelectedNodeView(
  graph: WorkflowDefinition,
  selectedNodeId: string | null
): SelectedNodeView | null {
  if (!selectedNodeId) return null;
  const node = graph.nodes[selectedNodeId];
  if (!node) return null;

  return {
    id: node.id,
    type: node.type,
    position: { x: node.position.x, y: node.position.y },
    data: toNodeViewData(node),
  };
}

export interface ReactFlowNodeView {
  id: string;
  position: { x: number; y: number };
  type: NodeType;
  data: Record<string, unknown>;
  selected: boolean;
}

export interface ReactFlowEdgeView extends WorkflowEdge {
  type: 'default';
  animated: boolean;
  style: {
    stroke: string;
    strokeWidth: number;
    transition: string;
    opacity: number;
  };
}

/**
 * Derives the canvas view from the graph plus the two slice-owned inputs.
 * The stroke values are the pre-existing editor values and are intentionally
 * unchanged in this migration phase.
 */
const nodeViewCache = new WeakMap<WorkflowNode, Map<boolean, ReactFlowNodeView>>();
const edgeViewCache = new WeakMap<WorkflowEdge, Map<boolean, ReactFlowEdgeView>>();

function getReactFlowNodeView(
  node: WorkflowNode,
  selected: boolean,
): ReactFlowNodeView {
  let variants = nodeViewCache.get(node);
  if (!variants) {
    variants = new Map<boolean, ReactFlowNodeView>();
    nodeViewCache.set(node, variants);
  }
  const cached = variants.get(selected);
  if (cached) return cached;

  const view: ReactFlowNodeView = {
    id: node.id,
    position: { x: node.position.x, y: node.position.y },
    type: node.type,
    data: toNodeViewData(node),
    selected,
  };
  variants.set(selected, view);
  return view;
}

function getReactFlowEdgeView(
  edge: WorkflowEdge,
  active: boolean,
): ReactFlowEdgeView {
  let variants = edgeViewCache.get(edge);
  if (!variants) {
    variants = new Map<boolean, ReactFlowEdgeView>();
    edgeViewCache.set(edge, variants);
  }
  const cached = variants.get(active);
  if (cached) return cached;

  const view: ReactFlowEdgeView = {
    ...edge,
    type: 'default',
    animated: active,
    style: {
      stroke: active ? '#ffffff' : '#c8c8c8',
      strokeWidth: active ? 5 : 4,
      transition: 'stroke 0.4s ease, stroke-width 0.4s ease',
      opacity: 1,
    },
  };
  variants.set(active, view);
  return view;
}

/**
 * Derives the canvas view while retaining per-node and per-edge object identity.
 * Graph transitions are immutable, so unchanged domain objects can safely reuse
 * their React Flow projections. Selection or runtime changes then replace only
 * the affected node/edge projections instead of invalidating the whole canvas.
 */
export function deriveReactFlowView(
  graph: WorkflowDefinition,
  selectedNodeId: string | null,
  activeEdges: Record<string, boolean>
): { nodes: ReactFlowNodeView[]; edges: ReactFlowEdgeView[] } {
  const nodes = Object.values(graph.nodes).map((node) =>
    getReactFlowNodeView(node, selectedNodeId === node.id)
  );

  const edges = Object.values(graph.edges).map((edge) =>
    getReactFlowEdgeView(edge, !!activeEdges[edge.id])
  );

  return { nodes, edges };
}
