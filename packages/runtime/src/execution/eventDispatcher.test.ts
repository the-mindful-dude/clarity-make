import {describe, expect, it, vi} from "vitest";
import type {DomainExecutionEvent, WorkflowEventSink} from "@neuron/shared";
import {WorkflowEventDispatcher} from "./eventDispatcher";

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    return {promise, resolve};
}

describe("WorkflowEventDispatcher", () => {
    it("does not wait for a slow sink and preserves FIFO delivery", async () => {
        const gate = deferred();
        const delivered: DomainExecutionEvent[] = [];
        const sink: WorkflowEventSink = {
            emit: vi.fn(async event => {
                if (delivered.length === 0) await gate.promise;
                delivered.push(event);
            })
        };
        const dispatcher = new WorkflowEventDispatcher(sink, 4);

        expect(dispatcher.dispatch({type: "node.started", nodeId: "a"})).toBe(true);
        expect(dispatcher.dispatch({type: "node.succeeded", nodeId: "a", output: {ok: true}})).toBe(true);
        expect(dispatcher.queuedCount).toBe(1);
        expect(delivered).toHaveLength(0);

        gate.resolve();
        await vi.waitFor(() => expect(delivered).toHaveLength(2));
        expect(delivered.map(event => event.type)).toEqual(["node.started", "node.succeeded"]);
    });

    it("isolates sink failures and continues delivering later events", async () => {
        const delivered: DomainExecutionEvent[] = [];
        const sink: WorkflowEventSink = {
            emit: vi.fn(async event => {
                if (event.nodeId === "bad") throw new Error("transport unavailable");
                delivered.push(event);
            })
        };
        const dispatcher = new WorkflowEventDispatcher(sink);

        dispatcher.dispatch({type: "node.started", nodeId: "bad"});
        dispatcher.dispatch({type: "node.started", nodeId: "good"});

        await vi.waitFor(() => expect(delivered).toHaveLength(1));
        expect(delivered[0].nodeId).toBe("good");
    });

    it("bounds the queue and explicitly rejects newest events on overflow", async () => {
        const gate = deferred();
        const sink: WorkflowEventSink = {
            emit: vi.fn(() => gate.promise)
        };
        const dispatcher = new WorkflowEventDispatcher(sink, 1);

        expect(dispatcher.dispatch({type: "node.started", nodeId: "in-flight"})).toBe(true);
        expect(dispatcher.dispatch({type: "node.started", nodeId: "queued"})).toBe(true);
        expect(dispatcher.dispatch({type: "node.started", nodeId: "overflow"})).toBe(false);
        expect(dispatcher.queuedCount).toBe(1);

        gate.resolve();
        await vi.waitFor(() => expect(sink.emit).toHaveBeenCalledTimes(2));
    });

    it("rejects an invalid queue capacity", () => {
        const sink: WorkflowEventSink = {emit: vi.fn(async () => undefined)};
        expect(() => new WorkflowEventDispatcher(sink, 0)).toThrow("maxQueuedEvents");
    });
});
