import {
    BaseNodeConfig,
    createContextEntry,
    ExecutionSignal,
    logger,
    NodeType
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
        reject:¶»§q«^