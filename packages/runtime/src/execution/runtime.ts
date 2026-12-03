import {
    BaseNodeConfig,
    createContextEntry,
    ExecutionSignal,
    logger,
    NodeType,
    NodeExecutorRegistry
} from "@neuron/shared";
import type {IVaultResolver, WorkflowVariableSource} from "@neuron/shared";
import {NodeRunner} from "./nodeRunner";
import {WorkflowEventDispatcher} from "./eventDispatcher";
import {resolveConfig} from "../utils";
import type {ExecuteWorkflowType, RuntimeGraphEdge, RuntimeGraphNode} from "../types";
import {getEdgeTargets} from "../utils/branching";

export class Execution {
    readonly executed = new Set<string>();
    readonly success = new Set<string>();
    readonly failed = new Set<string>();
    readonly running = new Set<string>();
    readonly compensationOrder: Array<{nodeId: string; compensationNodeId: string; output: any}> = [];
    compensationRequired = false;
    compensationStarted = false;
    failureContext: {message: string; name?: string} | null = null;

    readonly incoming: Record<string, string[]> = {};
    readonly outgoing: Record<string, string[]> = {};
    readonly nodeMap: Record<string, RuntimeGraphNode> = {};
    readonly compensationNodeIds = new Set<string>();

    readonly contextNode: Record<string, any> = { isPresent: false };
    readonly nodesContext: Record<string, any> = {};
    readonly globalVariables: Record<string, string> = {};

    public finalResponse: any = null;

    private activeNodeExecutions = 0;
    private readonly nodeWaiters: Array<{
        resolve: (release: () => void) => void;
        reject: (reason: unknown) => void;
        signal?: AbortSignal;
        onAbort?: () => void;
    }> = [];

    async acquireNodeSlot(signal?: AbortSignal): Promise<() => void> {
        if (signal?.aborted) throw signal.reason ?? new Error("Execution cancelled");
        if (this.activeNodeExecutions < 10) {
            this.activeNodeExecutions++;
            return this.createNodeSlotRelease();
        }
        if (this.nodeWaiters.length >= 100) {
            throw new Error("Node execution queue is full");
        }

        return new Promise((resolve, reject) => {
            const waiter = { resolve, reject, signal } as (typeof this.nodeWaiters)[number];
            waiter.onAbort = () => {
                const index = this.nodeWaiters.indexOf(waiter);
                if (index >= 0) this.nodeWaiters.splice(index, 1);
                reject(signal?.reason ?? new Error("Execution cancelled"));
            };
            signal?.addEventListener("abort", waiter.onAbort, { once: true });
            this.nodeWaiters.push(waiter);
        });
    }

    private createNodeSlotRelease(): () => void {
        let released = false;
        return () => {
            if (released) return;
            released = true;
            const waiter = this.nodeWaiters.shift();
            if (waiter) {
                if (waiter.onAbort) waiter.signal?.removeEventListener("abort", waiter.onAbort);
                waiter.resolve(this.createNodeSlotRelease());
            } else {
                this.activeNodeExecutions--;
            }
        };
    }

    initialize(graph: RuntimeGraphNode[], edges: RuntimeGraphEdge[]): void {
        const nodeIds = new Set<string>();
        for (const node of graph) {
            if (nodeIds.has(node.id)) {
                throw new Error(`Duplicate node ID '${node.id}' in workflow graph`);
            }
            if (node.id === "__proto__" || node.id === "constructor" || node.id === "prototype") {
                throw new Error(`Reserved node ID '${node.id}' in workflow graph`);
            }
            nodeIds.add(node.id);
            this.nodeMap[node.id] = node;
            const compensationNodeId = (node.config as BaseNodeConfig)?.executionConfig?.compensationNodeId;
            if (compensationNodeId !== undefined) this.compensationNodeIds.add(compensationNodeId);
            this.incoming[node.id] = [];
            this.outgoing[node.id] = [];

            if (node.type.includes("Utility.Context")) {
                this.contextNode.isPresent = true;
            }
        }

        for (const node of graph) {
            const compensationNodeId = (node.config as BaseNodeConfig)?.executionConfig?.compensationNodeId;
            if (compensationNodeId === undefined) continue;
            const compensationNode = this.nodeMap[compensationNodeId];
            if (!compensationNode || compensationNodeId === node.id) {
                throw new Error("Invalid compensationNodeId '" + compensationNodeId + "' on node '" + node.id + "'");
            }
            if ((compensationNode.config as BaseNodeConfig)?.executionConfig?.compensationNodeId) {
                throw new Error("Compensation nodes cannot declare nested compensation actions: " + compensationNodeId);
            }
        }

        for (const edge of edges) {
            if (!this.nodeMap[edge.source] || !this.nodeMap[edge.target]) continue;
            this.incoming[edge.target].push(edge.source);
            this.outgoing[edge.source].push(edge.target);
        }
    }
}

export class Runtime {
    private readonly workflowId: string;
    private readonly userId: string;
    private readonly executorId: string;
    private readonly nodes: RuntimeGraphNode[];
    private readonly edges: RuntimeGraphEdge[];

    private readonly vault?: IVaultResolver;
    private readonly variables?: WorkflowVariableSource;
    private readonly eventDispatcher?: WorkflowEventDispatcher;
    private readonly signal?: AbortSignal;
    private readonly executors: NodeExecutorRegistry;

    constructor(params: ExecuteWorkflowType) {
        this.workflowId = params.workflowId;
        this.userId = params.userId;
        this.executorId = params.executionId;
        this.nodes = params.graph.nodes;
        this.edges = params.graph.edges;
        this.vault = params.vault;
        this.variables = params.variables;
        this.eventDispatcher = params.events ? new WorkflowEventDispatcher(params.events) : undefined;
        this.signal = params.signal;
        this.executors = params.executors;
    }

    public async execute(): Promise<{
        nodesContext: Record<string, any>;
        globalVariables: Record<string, string>;
        response: any;
    }> {
        if (this.signal?.aborted) throw this.signal.reason ?? new Error('Execution cancelled');
        const execution = new Execution();
        execution.initialize(this.nodes, this.edges);
        if (this.variables) {
            Object.assign(execution.globalVariables, await this.variables.getForWorkflow(this.workflowId));
        }

        await this._executeWith(execution);

        return {
            nodesContext: execution.nodesContext,
            globalVariables: execution.globalVariables,
            response: execution.finalResponse
        };
    }

    private async _executeWith(execution: Execution): Promise<void> {
        logger.info("Runtime", "Workflow execution started", {
            workflowId: this.workflowId,
            executorId: this.executorId
        });

        const startNodes = this.nodes.filter(node => execution.incoming[node.id]?.length === 0 && !execution.compensationNodeIds.has(node.id));
        try {
            await this.runNodes(startNodes.map(node => node.id), execution);
        } catch (error) {
            await this.runCompensations(execution, error);
            throw error;
        }

        if (execution.compensationRequired) {
            await this.runCompensations(execution, execution.failureContext ?? undefined);
        }

        logger.info("Runtime", "Workflow execution completed", {
            workflowId: this.workflowId,
            status: execution.finalResponse ? "terminal_response_sent" : "finished"
        });
    }

    private async runNode(nodeId: string, execution: Execution): Promise<void> {
        if (this.signal?.aborted) throw this.signal.reason ?? new Error('Execution cancelled');
        if (execution.executed.has(nodeId) || execution.running.has(nodeId) || execution.compensationNodeIds.has(nodeId)) return;

        const node = execution.nodeMap[nodeId];
        if (!node) throw new Error(`Unknown Node Error: ${nodeId}`);

        execution.running.add(nodeId);
        let releaseNodeSlot: (() => void) | undefined;
        let failureEventEmitted = false;
        try {
            const resolvedConfig = await resolveConfig(
                node.config,
                execution.nodesContext,
                {
                    variables: execution.globalVariables,
                    vault: this.vault
                }
            );

            logger.debug("Runtime", "Workflow resolved configs", resolvedConfig);

            releaseNodeSlot = await execution.acquireNodeSlot(this.signal);
            this.eventDispatcher?.dispatch({ type: "node.started", nodeId });
            const runner = new NodeRunner(this.executors);
            const { result, signal } = await runner.run(node, resolvedConfig, this.signal);
            releaseNodeSlot();
            releaseNodeSlot = undefined;

            const output = result.data;
            const policy = node.config as BaseNodeConfig;

            logger.debug("Runtime", "Workflow execution result", {
                result: output,
                policy,
                nodeType: node?.type,
                nodeConfig: node?.config
            });


            if (signal !== "success") {
                execution.failed.add(nodeId);
                if (
                    policy?.executionConfig?.errorHandling?.continueOnError !== true &&
                    !execution.failureContext
                ) {
                    execution.failureContext = {
                        message: result.error?.message || ("Node execution failed: " + nodeId),
                        name: "NodeExecutionError"
                    };
                }
                if (!failureEventEmitted) {
                    failureEventEmitted = true;
                    this.eventDispatcher?.dispatch({
                        type: "node.failed",
                        nodeId,
                        error: result.error?.message
                    });
                }
            } else {
                execution.success.add(nodeId);
                const compensationNodeId = (node.config as BaseNodeConfig)?.executionConfig?.compensationNodeId;
                if (compensationNodeId) {
                    execution.compensationOrder.push({nodeId, compensationNodeId, output});
                }
                if (execution.contextNode.isPresent) {
                    execution.contextNode[nodeId] = createContextEntry(node, output, performance.now());
                }
            }


            if (output?.__isTerminal) {
                execution.finalResponse = {
                    status: output.status,
                    headers: output.headers,
                    body: output.body
                };
            }

            execution.nodesContext[nodeId] = output;
            execution.executed.add(nodeId);

            if (signal === "success") {
                this.eventDispatcher?.dispatch({ type: "node.succeeded", nodeId, output });
            }

            // Preserve a completed side effect in the compensation ledger before honoring cancellation.
            if (this.signal?.aborted) throw this.signal.reason ?? new Error('Execution cancelled');

            // Allow Error/Timeout routes to trigger even if continueOnError is false
            await this.triggerNext(nodeId, output, signal, execution);

            if (signal !== "success" && policy?.executionConfig?.errorHandling?.continueOnError !== true) {
                execution.compensationRequired = true;
                return;
            }

        } catch (e: any) {
            if (this.signal?.aborted) throw this.signal.reason ?? e;
            logger.error("Runtime", `Node execution failed: ${nodeId}`, e, {
                nodeType: node.type,
                workflowId: this.workflowId
            });

            execution.failed.add(nodeId);
            if ((node.config as BaseNodeConfig)?.executionConfig?.errorHandling?.continueOnError !== true) {
                execution.compensationRequired = true;
                if (!execution.failureContext) {
                    execution.failureContext = {message: e?.message || String(e), name: e?.name || "NodeExecutionError"};
                }
            }
            if (!failureEventEmitted) {
                failureEventEmitted = true;
                this.eventDispatcher?.dispatch({
                    type: "node.failed",
                    nodeId,
                    error: e?.message || String(e)
                });
            }
        } finally {
            releaseNodeSlot?.();
            execution.running.delete(nodeId);
        }
    }

    private async triggerNext(nodeId: string, output: any, signal: ExecutionSignal, execution: Execution) {
        const node = execution.nodeMap[nodeId];
        const policy = node.config as BaseNodeConfig;

        if (signal !== "success" && policy?.executionConfig?.errorHandling?.fallbackNodeId) {
            await this.runNode(policy.executionConfig.errorHandling.fallbackNodeId, execution);
            return;
        }

        const nextNodeIds = getEdgeTargets(
            node.type as NodeType,
            nodeId,
            this.edges,
            output,
            signal
        );


        const readyNodes = nextNodeIds.filter(id => {
            // Error, Timeout, and Retry Failed routes trigger immediately
            if (signal !== "success") return true;

            // Success route waits for all incoming parents to be executed
            return execution.incoming[id]?.every(parent => execution.executed.has(parent));
        });

        await this.runNodes(readyNodes, execution);
    }

    private async runNodes(nodeIds: string[], execution: Execution): Promise<void> {
        const results = await Promise.allSettled(nodeIds.map(id => this.runNode(id, execution)));
        const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
        if (rejected) throw rejected.reason;
    }

    private async runCompensations(execution: Execution, cause?: unknown): Promise<void> {
        if (execution.compensationStarted) return;
        execution.compensationStarted = true;
        const failure = cause instanceof Error
            ? {message: cause.message, name: cause.name}
            : cause && typeof cause === "object" && "message" in cause
                ? {message: String((cause as {message: unknown}).message), name: "name" in cause ? String((cause as {name: unknown}).name) : undefined}
                : cause === undefined ? execution.failureContext : {message: String(cause)};

        for (const completed of [...execution.compensationOrder].reverse()) {
            const compensationNode = execution.nodeMap[completed.compensationNodeId];
            if (!compensationNode) {
                logger.error("Runtime", "Compensation node not found", new Error(completed.compensationNodeId), {
                    workflowId: this.workflowId,
                    originalNodeId: completed.nodeId,
                    compensationNodeId: completed.compensationNodeId
                });
                continue;
            }

            try {
                const resolvedConfig = await resolveConfig(
                    compensationNode.config,
                    execution.nodesContext,
                    {variables: execution.globalVariables, vault: this.vault}
                );
                const compensationContext = {
                    originalNodeId: completed.nodeId,
                    originalOutput: completed.output,
                    failure
                };
                this.eventDispatcher?.dispatch({type: "node.started", nodeId: compensationNode.id});
                const runner = new NodeRunner(this.executors);
                const result = await runner.run(compensationNode, resolvedConfig, undefined, compensationContext);
                if (result.signal !== "success") {
                    throw new Error(result.result.error?.message || ("Compensation failed: " + compensationNode.id));
                }
                this.eventDispatcher?.dispatch({
                    type: "node.succeeded",
                    nodeId: compensationNode.id,
                    output: result.result.data
                });
            } catch (error: any) {
                this.eventDispatcher?.dispatch({
                    type: "node.failed",
                    nodeId: compensationNode.id,
                    error: error?.message || "Compensation failed"
                });
                logger.error("Runtime", "Compensation action failed", error, {
                    workflowId: this.workflowId,
                    originalNodeId: completed.nodeId,
                    compensationNodeId: completed.compensationNodeId
                });
            }
        }
    }
}