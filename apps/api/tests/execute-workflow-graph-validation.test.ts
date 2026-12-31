import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
    runtimeConstructor: vi.fn(),
    runtimeExecute: vi.fn(),
    loggerInfo: vi.fn(),
}));

vi.mock("@neuron/runtime", () => ({
    Runtime: class {
        constructor(options: unknown) {
            mocks.runtimeConstructor(options);
        }
        execute() {
            return mocks.runtimeExecute();
        }
    },
}));

vi.mock("@neuron/shared", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@neuron/shared")>();
    return {
        ...actual,
        logger: {...actual.logger, info: mocks.loggerInfo},
    };
});

import {ExecuteWorkflowUseCase} from "../src/application/execute-workflow.use-case";

const collaborators = {
    vault: {resolve: vi.fn()},
    variables: {get: vi.fn()},
    events: {publish: vi.fn()},
};
const executors = {} as any;

beforeEach(() => {
    vi.clearAllMocks();
    mocks.runtimeExecute.mockResolvedValue({
        nodesContext: {},
        globalVariables: {},
        response: null,
    });
});

describe("ExecuteWorkflowUseCase graph boundary", () => {
    it.each([
        ["duplicate node identities", {
            nodes: [{id: "n1", type: "Trigger.Manual"}, {id: "n1", type: "Utility.Output"}],
            edges: [],
        }],
        ["dangling edge endpoints", {
            nodes: [{id: "n1", type: "Trigger.Manual"}],
            edges: [{id: "e1", source: "n1", target: "missing"}],
        }],
        ["malformed node shape", {
            nodes: [{id: "n1"}],
            edges: [],
        }],
        ["empty graphs", {nodes: [], edges: []}],
    ])("rejects %s before runtime initialization", async (_label, graph) => {
        const useCase = new ExecuteWorkflowUseCase({collaborators: collaborators as any, executors});
        await expect(useCase.execute({
            executionId: "execution-1",
            workflowId: "workflow-1",
            userId: "user-1",
            graph,
        })).rejects.toThrow("Invalid workflow graph");

        expect(mocks.runtimeConstructor).not.toHaveBeenCalled();
        expect(mocks.runtimeExecute).not.toHaveBeenCalled();
    });

    it("passes the validated graph, including editor metadata, into the runtime", async () => {
        const graph = {
            nodes: [{id: "n1", type: "Utility.Output", position: {x: 10, y: 20}}],
            edges: [],
        };
        const useCase = new ExecuteWorkflowUseCase({collaborators: collaborators as any, executors});

        await useCase.execute({
            executionId: "execution-1",
            workflowId: "workflow-1",
            userId: "user-1",
            graph,
        });

        expect(mocks.runtimeConstructor).toHaveBeenCalledWith(expect.objectContaining({
            graph: expect.objectContaining({
                nodes: [expect.objectContaining({id: "n1", position: {x: 10, y: 20}})],
                edges: [],
            }),
        }));
        expect(mocks.runtimeExecute).toHaveBeenCalledTimes(1);
    });
});
