import { create } from 'zustand';
import type { GlobalVariable, WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@neuron/shared';
import type {
  ActionEnvelope, GraphState, WorkflowDeploymentRecord, WorkflowMetadata,
} from './types';
import {
  addEdge as addEdgeTransition, addNode as addNodeTransition, createInitialGraphState,
  deleteEdge as deleteEdgeTransition, deleteNode as deleteNodeTransition, graphReducer,
  resetGraph as resetGraphTransition, setDeployment as setDeploymentTransition,
  setGraph as setGraphTransition, setWorkflowId as setWorkflowIdTransition,
  setWorkflowMetadata as setWorkflowMetadataTransition, updateDeployment as updateDeploymentTransition,
  updateDirtyState as updateDirtyStateTransition, updateEdge as updateEdgeTransition,
  updateGlobalVars as updateGlobalVarsTransition, updateNode as updateNodeTransition,
  updateNodePosition as updateNodePositionTransition,
} from './transitions/graph';

interface GraphHistorySnapshot {
  graph: WorkflowDefinition;
  globalVariables: Record<string, GlobalVariable>;
}

export interface GraphStore extends GraphState {
  undoStack: GraphHistorySnapshot[];
  redoStack: GraphHistorySnapshot[];
  canUndo: boolean;
  canRedo: boolean;
  setWorkflowId: (workflowId: string) => void;
  setGraph: (graph: WorkflowDefinition) => void;
  setWorkflowMetadata: (workflow: WorkflowMetadata) => void;
  addNode: (node: WorkflowNode) => void;
  updateNode: (id: string, payload: Record<string, unknown>) => void;
  updateNodePosition: (id: string, position: { x: number; y: number }) => void;
  deleteNode: (id: string) => void;
  addEdge: (edge: WorkflowEdge) => void;
  deleteEdge: (id: string) => void;
  updateEdge: (id: string, payload: Partial<WorkflowEdge>) => void;
  updateGlobalVars: (globalVariables: Record<string, GlobalVariable>) => void;
  setDeployment: (deployment: Record<string, WorkflowDeploymentRecord> | null) => void;
  updateDeployment: (deployment: WorkflowDeploymentRecord) => void;
  updateDirtyState: (dirty?: boolean) => void;
  markClean: () => void;
  undo: () => void;
  redo: () => void;
  replaceGraph: (graph: WorkflowDefinition, globalVariables: Record<string, GlobalVariable>) => void;
  resetGraph: () => void;
  dispatch: (action: ActionEnvelope) => void;
}

const HISTORY_LIMIT = 100;
const snapshot = (state: GraphState): GraphHistorySnapshot => ({
  graph: state.graph,
  globalVariables: state.globalVariables,
});

function withHistory(state: GraphStore, next: GraphState): Partial<GraphStore> {
  if (next === state || (!next.isDirty && next.graph === state.graph && next.globalVariables === state.globalVariables)) {
    return {};
  }
  return {
    ...next,
    undoStack: [...state.undoStack.slice(-(HISTORY_LIMIT - 1)), snapshot(state)],
    redoStack: [],
    canUndo: true,
    canRedo: false,
  };
}

/** Single owner of graph state and bounded undo/redo history. */
export const graphStore = create<GraphStore>()((set) => ({
  ...createInitialGraphState(),
  undoStack: [],
  redoStack: [],
  canUndo: false,
  canRedo: false,
  setWorkflowId: (workflowId) => set((state) => ({
    ...setWorkflowIdTransition(state, workflowId),
    undoStack: [], redoStack: [], canUndo: false, canRedo: false,
  })),
  setGraph: (graph) => set((state) => ({
    ...setGraphTransition(state, graph),
    undoStack: [], redoStack: [], canUndo: false, canRedo: false,
  })),
  setWorkflowMetadata: (workflow) => set((state) => setWorkflowMetadataTransition(state, workflow)),
  addNode: (node) => set((state) => withHistory(state, addNodeTransition(state, node))),
  updateNode: (id, payload) => set((state) => withHistory(state, updateNodeTransition(state, id, payload))),
  updateNodePosition: (id, position) => set((state) => withHistory(state, updateNodePositionTransition(state, id, position))),
  deleteNode: (id) => set((state) => withHistory(state, deleteNodeTransition(state, id))),
  addEdge: (edge) => set((state) => withHistory(state, addEdgeTransition(state, edge))),
  deleteEdge: (id) => set((state) => withHistory(state, deleteEdgeTransition(state, id))),
  updateEdge: (id, payload) => set((state) => withHistory(state, updateEdgeTransition(state, id, payload))),
  updateGlobalVars: (globalVariables) => set((state) => withHistory(state, updateGlobalVarsTransition(state, globalVariables))),
  setDeployment: (deployment) => set((state) => setDeploymentTransition(state, deployment)),
  updateDeployment: (deployment) => set((state) => updateDeploymentTransition(state, deployment)),
  updateDirtyState: (dirty) => set((state) => updateDirtyStateTransition(state, dirty)),
  markClean: () => set((state) => updateDirtyStateTransition(state, false)),
  undo: () => set((state) => {
    const previous = state.undoStack[state.undoStack.length - 1];
    if (!previous) return state;
    const redoStack = [...state.redoStack, snapshot(state)].slice(-HISTORY_LIMIT);
    const undoStack = state.undoStack.slice(0, -1);
    return {
      graph: previous.graph,
      globalVariables: previous.globalVariables,
      isDirty: true,
      undoStack,
      redoStack,
      canUndo: undoStack.length > 0,
      canRedo: true,
    };
  }),
  redo: () => set((state) => {
    const next = state.redoStack[state.redoStack.length - 1];
    if (!next) return state;
    const undoStack = [...state.undoStack, snapshot(state)].slice(-HISTORY_LIMIT);
    const redoStack = state.redoStack.slice(0, -1);
    return {
      graph: next.graph,
      globalVariables: next.globalVariables,
      isDirty: true,
      undoStack,
      redoStack,
      canUndo: true,
      canRedo: redoStack.length > 0,
    };
  }),
  replaceGraph: (graph, globalVariables) => set((state) => ({
    graph,
    globalVariables,
    isDirty: true,
    undoStack: [...state.undoStack.slice(-(HISTORY_LIMIT - 1)), snapshot(state)],
    redoStack: [],
    canUndo: true,
    canRedo: false,
  })),
  resetGraph: () => set(() => ({
    ...resetGraphTransition(),
    undoStack: [], redoStack: [], canUndo: false, canRedo: false,
  })),
  dispatch: (action) => set((state) => graphReducer(state, action)),
}));

/** Stable reference for non-React callers (adapters/commands/bootstrap only). */
export const dispatchGraphAction = (action: ActionEnvelope): void => {
  graphStore.getState().dispatch(action);
};
