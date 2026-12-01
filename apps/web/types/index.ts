import type {
  WorkflowActionType,
  WorkflowEditorActionType,
} from '@/constants';
import type {
  DeployedWorkflowV1,
  WorkflowV1 as WorkflowTable,
} from '@neuron/shared/client';
import type {
  GlobalVariable,
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
  ExecutionV1,
  ExecutionLogV1,
} from '@neuron/shared';

export type DeployedWorkflow = DeployedWorkflowV1;

export type ExecutionLogStatus = 'pending' | 'running' | 'success' | 'error';

export type ExecutionLog = ExecutionLogV1;

export type Execution<TResult = unknown> = ExecutionV1 & { result?: TResult | null };

export enum ExecutionStatus {
  IDLE = 'idle',
  RUNNING = 'running',
  SUCCESS = 'success',
  ERROR = 'error',
  FAILED = 'failed',
}

export interface RuntimeState {
  nodeStatus: Record<string, ExecutionStatus>;
  activeEdges: Record<string, boolean>;
  executions: Record<string, Execution>;
  logs: Record<string, ExecutionLog>;
}

export enum RuntimeActionType {
  SET_NODE_STATUS = 'SET_NODE_STATUS',
  SET_EDGE_ACTIVE = 'SET_EDGE_ACTIVE',
  SET_EXECUTIONS = 'SET_EXECUTIONS',
  ADD_EXECUTION = 'ADD_EXECUTION',
  UPDATE_EXECUTION = 'UPDATE_EXECUTION',
  SET_LOGS = 'SET_LOGS',
  ADD_LOG = 'ADD_LOG',
  UPDATE_LOGS = 'UPDATE_LOGS',
  RESET_FLOW_VISUALS = 'RESET_FLOW_VISUALS',
  CLEAR_RUNTIME = 'CLEAR_RUNTIME',
}

export type RuntimeAction =
  | {
      type: RuntimeActionType.SET_NODE_STATUS;
      nodeId: string;
      status: ExecutionStatus;
    }
  | {
      type: RuntimeActionType.SET_EDGE_A¶»§q«^