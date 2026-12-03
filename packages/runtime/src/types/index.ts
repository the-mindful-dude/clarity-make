import type {IVaultResolver, NodeExecutorRegistry, WorkflowEventSink, WorkflowVariableSource} from "@neuron/shared";
import type {GraphNodeV1, GraphEdgeV1} from "@neuron/shared/client";

/**
 * The only node fields the engine consumes. Both persistence rows and domain
 * graph nodes satisfy this shape, so no adapter type leaks into the domain.
 * 
 * The `config` field is typed against the v1 versioned schema rather than `any`,
 * ensuring type safety at boundaries while preserving backward compatibility
 * for serialized payloads.
 */
export interface RuntimeGraphNode {
    id: string;
    type: string;
    config: GraphNodeV1["config"];
}

/** The only edge fields the traversal consumes. */
export interface RuntimeGraphEdge {
    id?: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    config?: GraphEdgeV1["config"];
}

export interface IRuntime {
    nodes: RuntimeGraphNode[];
    edges: RuntimeGraphEdge[];
}

export interface GraphDefinition {
    nodes: RuntimeGraphNode[];
    edges: RuntimeGraphEdge[];
}

export interface ExecuteWorkflowType {
    workflowId: string;
    userId: string;
    executionId: string;
    graph: GraphDefinition;
    /** Executor implementations are injected by the application composition root. */
    executors: NodeExecutorRegistry;
    /** Injected collaborators. Production callers supply the API adapters. */
    vault?: IVaultResolver;
    variables?: WorkflowVariableSource;
    events?: WorkflowEventSink;
    signal?: AbortSignal;
}

export type NodeExecutionResult =
    | { status: 'success'; data: any; error?: never; metrics: ExecutionMetrics }
    | { status: 'failed'; data: null; error: ExecutionError; metrics: ExecutionMetrics }
    | { status: 'timeout' | 'skipped'; data: null; error?: ExecutionError; metrics: ExecutionMetrics };

export interface ExecutionMetrics {
    durationMs: number;
    timestamp: string;
    memoryUsed?: number;
}

export interface ExecutionError {
    message: string;
    code: string;
    stack?: string;
}