import {beforeEach, describe, expect, it, vi} from "vitest";

// Capture frames handed to the injected transport so frozen wire strings are
// asserted as literals, independent of the editor action enum references.
const wire = vi.hoisted(() => ({channels: [] as string[], sends: [] as any[]}));

function workflowPublisher(workflowId: string) {
    return {
        dispatch: async (type: string, payload: object) => {
            wire.channels.push(`workflow_${workflowId}`);
            wire.sends.push({
                type: "broadcast",
                event: "workflow_action",
                payload: { type, ...payload },
            });
        },
    };
}

// The application broadcaster is exercised against a captured core transport.

import {WorkflowRealtimeEventSink} from "../src/adapters/WorkflowRealtimeEventSink.js";

describe("realtime wire contract (literal)", () => {
    beforeEach(() => {
        wire.channels.length = 0;
        wire.sends.length = 0;
    });

    it("uses the literal workflow_<id> channel prefix for any run id", async () => {
        for (const id of ["wf-42", "run_abc", "123"]) {
            await new WorkflowRealtimeEventSink(workflowPublisher(id)).emit({type: "node.started", nodeId: "n1"});
        }

        expect(wire.channels).toEqual([
            "workflow_wf-42",
            "workflow_run_abc",
            "workflow_123"
        ]);
    });

    it("sends the exact node.started frame", async () => {
        await new WorkflowRealtimeEventSink(workflowPublisher("wf-42")).emit({type: "node.started", nodeId: "n1"});

        expect(wire.channels).toEqual(["workflow_wf-42"]);
        expect(wire.sends).toEqual([
            {
                type: "broadcast",
                event: "workflow_action",
                payload: {
                    type: "NODE_EXECUTION_START",
                    nodeId: "n1"
                }
            }
        ]);
    });

    it("sends the exact node.succeeded frame with the output field", async () => {
        await new WorkflowRealtimeEventSink(workflowPublisher("wf-42")).emit({
            type: "node.succeeded",
            nodeId: "n1",
            output: {ok: true, count: 2}
        });

        expect(wire.channels).toEqual(["workflow_wf-42"]);
        expect(wire.sends).toEqual([
            {
                type: "broadcast",
                event: "workflow_action",
                payload: {
                    type: "NODE_EXECUTION_SUCCESS",
                    nodeId: "n1",
                    output: {ok: true, count: 2}
                }
            }
        ]);
    });

    it("sends the exact node.failed frames with the error field, including the second null error", async () => {
        const sink = new WorkflowRealtimeEventSink(workflowPublisher("wf-42"));

        // The runtime emits two node.failed events for a failing node: the
        // thrown error, then a null terminal error. Both must reach the wire.
        await sink.emit({type: "node.failed", nodeId: "n1", error: "boom"});
        await sink.emit({type: "node.failed", nodeId: "n1", error: null});

        expect(wire.channels).toEqual(["workflow_wf-42", "workflow_wf-42"]);
        expect(wire.sends).toEqual([
            {
                type: "broadcast",
                event: "workflow_action",
                payload: {
                    type: "NODE_EXECUTION_ERROR",
                    nodeId: "n1",
                    error: "boom"
                }
            },
            {
                type: "broadcast",
                event: "workflow_action",
                payload: {
                    type: "NODE_EXECUTION_ERROR",
                    nodeId: "n1",
                    error: null
                }
            }
        ]);
    });

    it("drops non-object events before opening a channel", async () => {
        const sink = new WorkflowRealtimeEventSink(workflowPublisher("wf-42"));
        const malformed: unknown[] = [null, undefined, 42, "node.started", true, []];

        for (const event of malformed) {
            await sink.emit(event as any);
        }

        expect(wire.channels).toEqual([]);
        expect(wire.sends).toEqual([]);
    });

    it("drops unknown event types before opening a channel", async () => {
        const sink = new WorkflowRealtimeEventSink(workflowPublisher("wf-42"));
        const malformed: unknown[] = [
            {},
            {type: "node.unknown", nodeId: "n1"},
            {type: "workflow.started", nodeId: "n1"},
            {type: "NODE_EXECUTION_START", nodeId: "n1"}
        ];

        for (const event of malformed) {
            await sink.emit(event as any);
        }

        expect(wire.channels).toEqual([]);
        expect(wire.sends).toEqual([]);
    });

    it("drops events with missing, empty or non-string node ids", async () => {
        const sink = new WorkflowRealtimeEventSink(workflowPublisher("wf-42"));
        const malformed: unknown[] = [
            {type: "node.started"},
            {type: "node.started", nodeId: ""},
            {type: "node.started", nodeId: 7},
            {type: "node.succeeded", output: {ok: true}},
            {type: "node.failed", nodeId: null, error: "boom"},
            {type: "node.started", nodeId: "x".repeat(257)}
        ];

        for (const event of malformed) {
            await sink.emit(event as any);
        }

        expect(wire.channels).toEqual([]);
        expect(wire.sends).toEqual([]);
    });

    it("drops events carrying fields outside the frozen domain union", async () => {
        const sink = new WorkflowRealtimeEventSink(workflowPublisher("wf-42"));
        const malformed: unknown[] = [
            {type: "node.started", nodeId: "n1", output: {}},
            {type: "node.succeeded", nodeId: "n1", error: "boom"},
            {type: "node.failed", nodeId: "n1", extra: true}
        ];

        for (const event of malformed) {
            await sink.emit(event as any);
        }

        expect(wire.channels).toEqual([]);
        expect(wire.sends).toEqual([]);
    });

    it("still sends the frozen frame after malformed events are dropped", async () => {
        const sink = new WorkflowRealtimeEventSink(workflowPublisher("wf-42"));

        await sink.emit({type: "node.started", nodeId: ""});
        await sink.emit({type: "node.failed", nodeId: "n1", error: null});

        expect(wire.channels).toEqual(["workflow_wf-42"]);
        expect(wire.sends).toEqual([
            {
                type: "broadcast",
                event: "workflow_action",
                payload: {
                    type: "NODE_EXECUTION_ERROR",
                    nodeId: "n1",
                    error: null
                }
            }
        ]);
    });
});
