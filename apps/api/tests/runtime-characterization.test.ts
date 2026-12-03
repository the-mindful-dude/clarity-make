import {beforeEach, describe, expect, it, vi} from "vitest";

const fakes = vi.hoisted(() => ({
    executors: {} as Record<string, (ctx: any) => Promise<{success: boolean; output: any}>>,
}));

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

    it("rejects duplicate and prototype-sensitive node IDs before execution", async () => {
        const makeRuntime = (id: string, duplicate = false) => new Runtime({ executors: fakes.executors as any, executors: fakes.executors as any,
            workflowId: "wf-invalid-graph",
            userId: "u-1",
            executionId: "ex-invalid-graph",
            graph: {
                nodes: [
                    {id, type: "Trigger.Manual", config: config()},
                    ...(duplicate ? [{id, type: "Utility.Output", config: config()}] : [])
                ],
                edges: []
            },
            variables: {getForWorkflow: async () => ({})}
        });

        await expect(makeRuntime("same-id", true).execute()).rejects.toThrow("Duplicate node ID");
        await expect(makeRuntime("__proto__").execute()).rejects.toThrow("Reserved node ID");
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

        const runtime = new Runtime({ executors: fakes.executors as any,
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
        const runtime = new Runtime({ executors: fakes.executors as any,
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
        const runtime = new Runtime({ executors: fakes.executors as any,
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

    it("does not duplicate a node failure when fallback routing itself throws", async () => {
        fakes.executors["Trigger.Manual"] = async () => {
            throw new Error("primary operation failed");
        };

        const seen: any[] = [];
        const sink = {emit: vi.fn(async (event: any) => void seen.push(event))};
        const runtime = new Runtime({ executors: fakes.executors as any,
            workflowId: "wf-fallback-invalid",
            userId: "u-1",
            executionId: "ex-fallback-invalid",
            graph: {
                nodes: [{
                    id: "primary",
                    type: "Trigger.Manual",
                    config: {
                        executionConfig: {
                            timeout: {enabled: true, durationMs: 1000},
                            errorHandling: {
                                continueOnError: false,
                                fallbackNodeId: "missing-fallback"
                            }
                        }
                    }
                }],
                edges: []
            },
            variables: {getForWorkflow: async () => ({})},
            events: sink
        });

        await runtime.execute();
        await vi.waitFor(() => expect(sink.emit).toHaveBeenCalledTimes(2));

        expect(seen.filter(event => event.type === "node.failed")).toEqual([
            {type: "node.failed", nodeId: "primary", error: "primary operation failed"}
        ]);
    });

    it("runs the configured fallback node even when continueOnError is false", async () => {
        fakes.executors["Trigger.Manual"] = async () => {
            throw new Error("primary operation failed");
        };
        fakes.executors["Utility.Output"] = async () => ({
            success: true,
            output: {recovered: true}
        });

        const runtime = new Runtime({ executors: fakes.executors as any,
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

        const runtime = new Runtime({ executors: fakes.executors as any,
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


describe("Runtime saga compensation", () => {
    beforeEach(() => {
        for (const key of Object.keys(fakes.executors)) delete fakes.executors[key];
    });

    it("compensates successful side effects in reverse completion order with original outputs", async () => {
        const calls: Array<{nodeId: string; output: any; failure: any}> = [];
        fakes.executors["Trigger.Manual"] = async () => ({success: true, output: {created: "resource-a"}});
        fakes.executors["Utility.Transform"] = async () => ({success: true, output: {created: "resource-b"}});
        fakes.executors["Utility.Debug"] = async () => { throw new Error("downstream failed"); };
        fakes.executors["Utility.Output"] = async ({compensationContext}: any) => {
            calls.push({
                nodeId: compensationContext.originalNodeId,
                output: compensationContext.originalOutput,
                failure: compensationContext.failure
            });
            return {success: true, output: {compensated: true}};
        };

        const runtime = new Runtime({ executors: fakes.executors as any,
            workflowId: "wf-saga",
            userId: "u-1",
            executionId: "ex-saga",
            graph: {
                nodes: [
                    {
                        id: "create-a",
                        type: "Trigger.Manual",
                        config: {executionConfig: {
                            timeout: {enabled: true, durationMs: 1000},
                            compensationNodeId: "undo-a"
                        }}
                    },
                    {
                        id: "create-b",
                        type: "Utility.Transform",
                        config: {executionConfig: {
                            timeout: {enabled: true, durationMs: 1000},
                            compensationNodeId: "undo-b"
                        }}
                    },
                    {
                        id: "fail",
                        type: "Utility.Debug",
                        config: {executionConfig: {
                            timeout: {enabled: true, durationMs: 1000},
                            errorHandling: {continueOnError: false}
                        }}
                    },
                    {id: "undo-a", type: "Utility.Output", config: config()},
                    {id: "undo-b", type: "Utility.Output", config: config()}
                ],
                edges: [
                    {id: "a-b", source: "create-a", target: "create-b", sourceHandle: "success"},
                    {id: "b-fail", source: "create-b", target: "fail", sourceHandle: "success"}
                ]
            },
            variables: {getForWorkflow: async () => ({})}
        });

        await runtime.execute();

        expect(calls).toEqual([
            {
                nodeId: "create-b",
                output: {created: "resource-b"},
                failure: {message: "downstream failed", name: "NodeExecutionError"}
            },
            {
                nodeId: "create-a",
                output: {created: "resource-a"},
                failure: {message: "downstream failed", name: "NodeExecutionError"}
            }
        ]);
    });

    it("does not let a compensation failure stop earlier compensations", async () => {
        const calls: string[] = [];
        fakes.executors["Trigger.Manual"] = async () => ({success: true, output: {created: true}});
        fakes.executors["Utility.Debug"] = async () => { throw new Error("workflow failed"); };
        fakes.executors["Utility.Output"] = async ({compensationContext}: any) => {
            calls.push(compensationContext.originalNodeId);
            if (compensationContext.originalNodeId === "create-b") {
                throw new Error("compensation failed");
            }
            return {success: true, output: null};
        };

        const runtime = new Runtime({ executors: fakes.executors as any,
            workflowId: "wf-saga-failure",
            userId: "u-1",
            executionId: "ex-saga-failure",
            graph: {
                nodes: [
                    {
                        id: "create-a",
                        type: "Trigger.Manual",
                        config: {executionConfig: {
                            timeout: {enabled: true, durationMs: 1000},
                            compensationNodeId: "undo-a"
                        }}
                    },
                    {
                        id: "create-b",
                        type: "Trigger.Manual",
                        config: {executionConfig: {
                            timeout: {enabled: true, durationMs: 1000},
                            compensationNodeId: "undo-b"
                        }}
                    },
                    {
                        id: "fail",
                        type: "Utility.Debug",
                        config: {executionConfig: {
                            timeout: {enabled: true, durationMs: 1000},
                            errorHandling: {continueOnError: false}
                        }}
                    },
                    {id: "undo-a", type: "Utility.Output", config: config()},
                    {id: "undo-b", type: "Utility.Output", config: config()}
                ],
                edges: [
                    {id: "a-b", source: "create-a", target: "create-b", sourceHandle: "success"},
                    {id: "b-fail", source: "create-b", target: "fail", sourceHandle: "success"}
                ]
            },
            variables: {getForWorkflow: async () => ({})}
        });

        await expect(runtime.execute()).resolves.toBeDefined();
        expect(calls).toEqual(["create-b", "create-a"]);
    });
});


describe("Runtime saga cancellation", () => {
    beforeEach(() => {
        for (const key of Object.keys(fakes.executors)) delete fakes.executors[key];
    });

    it("runs completed compensations after an in-flight node observes cancellation", async () => {
        let markStarted!: () => void;
        const started = new Promise<void>(resolve => { markStarted = resolve; });
        const compensationCalls: string[] = [];
        fakes.executors["Trigger.Manual"] = async () => ({success: true, output: {created: "resource"}});
        fakes.executors["Utility.Debug"] = async ({signal}: any) => new Promise<{success: boolean; output: any}>((_, reject) => {
            markStarted();
            signal.addEventListener("abort", () => reject(signal.reason), {once: true});
        });
        fakes.executors["Utility.Output"] = async ({compensationContext}: any) => {
            compensationCalls.push(compensationContext.originalNodeId);
            return {success: true, output: null};
        };

        const controller = new AbortController();
        const runtime = new Runtime({ executors: fakes.executors as any,
            workflowId: "wf-saga-abort",
            userId: "u-1",
            executionId: "ex-saga-abort",
            signal: controller.signal,
            graph: {
                nodes: [
                    {
                        id: "create",
                        type: "Trigger.Manual",
                        config: {executionConfig: {
                            timeout: {enabled: true, durationMs: 1000},
                            compensationNodeId: "undo"
                        }}
                    },
                    {
                        id: "wait",
                        type: "Utility.Debug",
                        config: {executionConfig: {timeout: {enabled: true, durationMs: 1000}}}
                    },
                    {id: "undo", type: "Utility.Output", config: config()}
                ],
                edges: [{id: "create-wait", source: "create", target: "wait", sourceHandle: "success"}]
            },
            variables: {getForWorkflow: async () => ({})}
        });

        const execution = runtime.execute();
        await started;
        controller.abort(new Error("operator cancelled"));
        await expect(execution).rejects.toThrow("operator cancelled");
        expect(compensationCalls).toEqual(["create"]);
    });
});


describe("Runtime timeout compensation safety", () => {
    beforeEach(() => {
        for (const key of Object.keys(fakes.executors)) delete fakes.executors[key];
    });

    it("waits for a timed-out node to finish cleanup before starting saga compensation", async () => {
        let cleanupComplete = false;
        let compensationStarted = false;
        fakes.executors["Trigger.Manual"] = async () => ({
            success: true,
            output: {resourceId: "resource-1"}
        });
        fakes.executors["Utility.Debug"] = async ({signal}: any) => new Promise((_, reject) => {
            signal.addEventListener("abort", () => {
                // Model an executor that needs time to release its external resource.
                setTimeout(() => {
                    cleanupComplete = true;
                    reject(signal.reason);
                }, 15);
            }, {once: true});
        });
        fakes.executors["Utility.Output"] = async ({compensationContext}: any) => {
            compensationStarted = true;
            expect(cleanupComplete).toBe(true);
            expect(compensationContext.originalNodeId).toBe("create");
            return {success: true, output: {compensated: true}};
        };

        const runtime = new Runtime({ executors: fakes.executors as any,
            workflowId: "wf-timeout-saga",
            userId: "u-1",
            executionId: "ex-timeout-saga",
            graph: {
                nodes: [
                    {
                        id: "create",
                        type: "Trigger.Manual",
                        config: {executionConfig: {
                            timeout: {enabled: true, durationMs: 1_000},
                            compensationNodeId: "undo"
                        }}
                    },
                    {
                        id: "timed-operation",
                        type: "Utility.Debug",
                        config: {executionConfig: {
                            timeout: {enabled: true, durationMs: 5},
                            errorHandling: {continueOnError: false}
                        }}
                    },
                    {id: "undo", type: "Utility.Output", config: config()}
                ],
                edges: [
                    {id: "create-operation", source: "create", target: "timed-operation", sourceHandle: "success"}
                ]
            },
            variables: {getForWorkflow: async () => ({})}
        });

        await runtime.execute();

        expect(cleanupComplete).toBe(true);
        expect(compensationStarted).toBe(true);
    });
});
