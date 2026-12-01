import {beforeEach, describe, expect, it, vi} from "vitest";

const fakes = vi.hoisted(() => ({
    executors: {} as Record<string, (ctx: any) => Promise<{success: boolean; output: any}>>,
}));

vi.mock("@neuron/nodes/server", () => ({nodeExecutors: fakes.executors}));

import {Runtime} from "../../../packages/runtime/src/execution/runtime";

function config(extra: Record<string, any> = {}) {
    return {
        ...extra,
        executionConfig: {timeout: {enabled: true, durationMs: 1000}}
    };
}

function graph(type: string, nodeConfig: any) {
    return {nodes: [{id: "n1", type, config: nodeConfig}], edges: []};
}

describe("Runtime with injected ports", () => {
    beforeEach(() => {
        for (const key of Object.keys(fakes.executors)) delete fakes.executors[key];
    });

    it("resolves variables and secrets through the injected ports and emits domain events", async () => {
        const seen: any[] = [];
        fakes.executors["Trigger.Manual"] = async ({config: resolved}: any) => ({
            success: true,
            output: {greeting: resolved.greeting, secret: resolved.secret}
        });

        const variables = {
            getForWorkflow: vi.fn(async (_workflowId: string) => ({greeting: "hello"}))
        };
        const vault = {resolve: vi.fn(async (_key: string) => "s3cret")};
        const sink = {emit: vi.fn(async (event: any) => void seen.push(event))};

        const runtime = new Runtime({
            workflowId: "wf-1",
            userId: "u-1",
            executionId: "ex-1",
            graph: graph("Trigger.Manual", config({
                greeting: "{{ Global.greeting }}",
                secret: "{{ Vault.token }}"
            })),
            vault,
            variables,
            events: sink
        });

        const result = await runtime.execute();

        expect(variables.getForWorkflow).toHaveBeenCalledWith("wf-1");
        expect(vault.resolve).toHaveBeenCalledWith("token");
        expect(seen).toEqual([
            {type: "node.started", nodeId: "n1"},
            {type: "node.succeeded", nodeId: "n1", output: {greeting: "hello", secret: "s3cret"}}
        ]);
        expect(result.nodesContext.n1).toEqual({greeting: "hello", secret: "s3cret"});
        expect(result.globalVariables).toEqual({greeting: "hello"});
        expect(result.response).toBeNull();
    });

    it("preserves the terminal response shape without the __isTerminal marker", async () => {
        fakes.executors["Network.Respond"] = async () => ({
            success: true,
            output: {
                __isTerminal: true,
                status: 201,
                headers: {"x-test": "1"},
                body: {ok: true}
            }
        });

        const sink = {emit: vi.fn(async (_event: any) => {})};
        const runtime = new Runtime({
            workflowId: "wf-1",
            userId: "u-1",
            executionId: "ex-1",
            graph: graph("Network.Respond", config()),
            variables: {getForWorkflow: async () => ({})},
            events: sink
        });

        const result = await runtime.execute();

        expect(result.response).toEqual({
            status: 201,
            headers: {"x-test": "1"},
            body: {ok: true}
        });
        expect(sink.emit).toHaveBeenCalledTimes(2);
        expect(sink.emit).toHaveBeenLastCalledWith({
            type: "node.succeeded",
            nodeId: "n1",
            output: {__isTerminal: true, status: 201, headers: {"x-test": "1"}, body: {ok: true}}
        });
    });

    it("emits node.failed exactly once per failure", async () => {
        fakes.executors["Trigger.Manual"] = async () => {
            throw new Error("boom");
        };

        const seen: any[] = [];
        const runtime = new Runtime({
            workflowId: "wf-1",
            userId: "u-1",
            executionId: "ex-1",
            graph: graph("Trigger.Manual", config()),
            variables: {getForWorkflow: async () => ({})},
            events: {emit: vi.fn(async (event: any) => void seen.push(event))}
        });

        const result = await runtime.execute();

        expect(seen).toEqual([
            {type: "node.started", nodeId: "n1"},
            {type: "node.failed", nodeId: "n1", error: "boom"}
        ]);
        expect(result.nodesContext.n1).toBeNull();
        expect(result.response).toBeNull();
    });
});


describe("Runtime failure recovery paths", () => {
    beforeEach(() => {
        for (const key of Object.keys(fakes.executors)) delete fakes.executors[key];
    });

    it("runs the configured fallback node even when continueOnError is false", async () => {
        fakes.executors["Trigger.Manual"] = async () => {
            throw new Error("primary operation failed");
        };
        fakes.executors["Utility.Output"] = async () => ({
            success: true,
            output: {recovered: true}
        });

        const runtime = new Runtime({
            workflowId: "wf-fallback",
            userId: "u-1",
            executionId: "ex-fallback",
            graph: {
                nodes: [
                    {
                        id: "primary",
                        type: "Trigger.Manual",
                        config: {
                            executionConfig: {
                                timeout: {enabled: true, durationMs: 1000},
                                errorHandling: {
                                    continueOnError: false,
                                    fallbackNodeId: "fallback"
                                }
                            }
                        }
                    },
                    {id: "fallback", type: "Utility.Output", config: config()}
                ],
                edges: [
                    {id: "success-route", source: "primary", target: "fallback", sourceHandle: "success"}
                ]
            },
            variables: {getForWorkflow: async () => ({})}
        });

        const result = await runtime.execute();

        expect(fakes.executors["Utility.Output"]).toBeDefined();
        expect(result.nodesContext.fallback).toEqual({recovered: true});
    });

    it("routes retry-exhausted failures through the matching error edge", async () => {
        fakes.executors["Trigger.Manual"] = async () => {
            throw new Error("primary operation failed");
        };
        fakes.executors["Utility.Output"] = async () => ({
            success: true,
            output: {recovered: "edge"}
        });

        const runtime = new Runtime({
            workflowId: "wf-error-edge",
            userId: "u-1",
            executionId: "ex-error-edge",
            graph: {
                nodes: [
                    {
                        id: "primary",
                        type: "Trigger.Manual",
                        config: config({executionConfig: {
                            timeout: {enabled: true, durationMs: 1000},
                            errorHandling: {continueOnError: false}
                        }})
                    },
                    {id: "fallback", type: "Utility.Output", config: config()}
                ],
                edges: [
                    {
                        id: "error-route",
                        source: "primary",
                        target: "fallback",
                        sourceHandle: "retry_exhausted"
                    }
                ]
            },
            variables: {getForWorkflow: async () => ({})}
        });

        const result = await runtime.execute();

        expect(result.nodesContext.fallback).toEqual({recovered: "edge"});
    });
});
