import type {BaseNode, BaseNodeConfig, NodeCategory, NodeType, WorkflowNode} from "./nodes.js";
import type {NodeConfigSchema} from "../config-schema";

export interface NodeCompensationContext {
    originalNodeId: string;
    originalOutput: any;
    failure: {message: string; name?: string} | null;
}

export interface NodeExecutorContext {
    nodeType: NodeType;
    config: BaseNodeConfig;
    input: any;
    signal?: AbortSignal;
    compensationContext?: NodeCompensationContext;
}

export type NodeExecutor = (
    ctx: NodeExecutorContext
) => Promise<ExecutorOutput>;

export type ExecutorOutput = {
    success: boolean;
    error?: string | null;
    output: any | null;
}

export interface NodeDefinition<TConfig = any> {
    type: NodeType;

    template: {
        key: string;
        label: string;
        description: string;
        category: NodeCategory;
        icon: any;

        defaultConfig: TConfig;
    };

    schema: NodeConfigSchema;
}
/** Runtime executor implementations supplied by the application composition root. */
export type NodeExecutorRegistry = Partial<Record<NodeType, NodeExecutor>>;
