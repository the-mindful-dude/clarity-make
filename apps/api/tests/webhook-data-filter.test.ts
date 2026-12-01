import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeWorkflow } from "../src/engine/execution";

const runtimeCapture = vi.hoisted(() => ({
    constructorArgs: [] as any[],
    result: { response: null, nodesContext: { done: true } },
}));

vi.mock("@neuron/runtime", () => ({
    Runtime: class {
        constructor(args: any) {
            runtimeCapture.constructorArgs.push(args);
        }
        async execute() {
            return runtimeCapture.result;
        }
    },
}));

const loggerMock = vi.hoisted(() => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
}));

vi.mock("@neuron/shared", () => ({
    logger: loggerMock,
    NODE_EXECUTION_START: "NODE_EXECUTION_START",
    NODE_EXECUTION_SUCCESS: "NODE_EXECUTION_SUCCESS",
    NODE_EXECUTION_ERROR: "NODE_EXECUTION_ERROR",
    NODE_KIND: { TRIGGER_WEBHOOK: "Trigger.Webhook" },
    WorkflowEditorActionType: {
        NODE_EXECUTION_START: "NODE_EXECUTION_START",
        NODE_EXECUTION_SUCCESS: "NODE_EXECUTION_SUCCESS",
        NODE_EXECUTION_ERROR: "NODE_EXECUTION_ERROR",
    },
}));

vi.mock("@neuron/db", () => ({
    VaultService: class {},
    getGlobalVariables: vi.fn(async () => []),
    workflowBroadcast: () => ({ dispatch: vi.fn(async () => {}) }),
}));

const BODY_SECRET = "body-secret-value";
const NESTED_SECRET = "nested-secret-value";
const QUERY_SECRET = "query-secret-value";
const HEADER_SECRET = "Bearer header-secret-value";

function graphWithTrig¶»§q«^