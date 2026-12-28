import {logger, NODE_KIND} from "@neuron/shared";
import {Runtime} from "@neuron/runtime";
import type {IVaultResolver, NodeExecutorRegistry, WorkflowEventSink, WorkflowVariableSource} from "@neuron/shared";
import {sanitizeWebhookData} from "../schemas/webhook-data.js";
import {deploymentGraphSchema} from "../schemas/deployment.js";

/** Domain-level result of one orchestrated workflow execution. */
export type WorkflowExecutionResult = {
    nodesContext: Record<string, any>;
    globalVariables: Record<string, string>;
    response: {
        status: number;
        headers?: Record<string, string>;
        body?: Record<string, any>;
    } | null;
};

export interface ExecuteWorkflowCommand {
    executionId: string;
    workflowId: string;
    graph: {
        nodes: any[];
        edges: any[];
    };
    userId: string;
    request?: any;
    signal?: AbortSignal;
}

export interface RuntimeCollaborators {
    vault: IVaultResolver;
    variables: WorkflowVariableSource;
    events: WorkflowEventSink;
}

export interface ExecuteWorkflowUseCaseDeps {
    collaborators: RuntimeCollaborators;
    executors: NodeExecutorRegistry;
}

/**
 * Single orchestration path for workflow execution. Controllers provide
 * transport concerns; adapters provide persistence/realtime collaborators;
 * projectors translate outcomes to wire/HTTP contracts.
 */
export class ExecuteWorkflowUseCase {
    constructor(private readonly deps: ExecuteWorkflowUseCaseDeps) {}

    async execute(command: ExecuteWorkflowCommand): Promise<WorkflowExecutionResult> {
        const graphResult = deploymentGraphSchema.safeParse(command.graph);
        if (!graphResult.success) {
            throw new Error("Invalid workflow graph: persisted or submitted graph failed execution validation");
        }
        // The boundary schema validates the persisted graph's executable shape; adapt its
        // intentionally loose editor-metadata type to the legacy runtime's stricter contract.
        const graph = graphResult.data as unknown as ConstructorParameters<typeof Runtime>[0]["graph"];
        const triggerNode = graph.nodes.find(n => n.type === NODE_KIND.TRIGGER_WEBHOOK);

        if (triggerNode) {
            if (!triggerNode.config) {
                throw new Error("Webhook trigger requires a configuration object");
            }
            Object.assign(triggerNode.config, {
                webhookData: sanitizeWebhookData(command.request)
            });
        }

        const runtime = new Runtime({
            executionId: command.executionId,
            workflowId: command.workflowId,
            graph,
            userId: command.userId,
            ...this.deps.collaborators,
            executors: this.deps.executors,
            signal: command.signal
        });

        const result = await runtime.execute();

        logger.info("Runtime", `Execution Result for ${command.executionId}`, {
            workflowId: command.workflowId,
            status: result
        });

        return result as WorkflowExecutionResult;
    }
}
