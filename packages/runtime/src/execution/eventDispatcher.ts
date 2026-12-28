import type {DomainExecutionEvent, WorkflowEventSink} from "@neuron/shared";
import {logger} from "@neuron/shared";

/**
 * Serializes workflow events without putting transport latency on the runtime
 * execution path. The queue is bounded; when full, the newest event is
 * rejected and the loss is explicitly logged rather than blocking execution.
 */
export class WorkflowEventDispatcher {
    private readonly queue: DomainExecutionEvent[] = [];
    private draining = false;
    private overflowReported = false;

    constructor(
        private readonly sink: WorkflowEventSink,
        private readonly maxQueuedEvents = 1_000
    ) {
        if (!Number.isSafeInteger(maxQueuedEvents) || maxQueuedEvents < 1) {
            throw new Error("maxQueuedEvents must be a positive safe integer");
        }
    }

    /** Number of events waiting behind the currently in-flight event. */
    get queuedCount(): number {
        return this.queue.length;
    }

    /**
     * Enqueue synchronously. Returns false when capacity is exhausted.
     * Sink failures are isolated and never reject workflow execution.
     */
    dispatch(event: DomainExecutionEvent): boolean {
        if (this.queue.length >= this.maxQueuedEvents) {
            if (!this.overflowReported) {
                this.overflowReported = true;
                logger.error("RuntimeEvents", "Workflow event queue is full; newest events will be dropped", {
                    maxQueuedEvents: this.maxQueuedEvents
                });
            }
            return false;
        }

        this.queue.push(event);
        void this.drain();
        return true;
    }

    private async drain(): Promise<void> {
        if (this.draining) return;
        this.draining = true;

        try {
            while (this.queue.length > 0) {
                const event = this.queue.shift()!;
                try {
                    await this.sink.emit(event);
                } catch (error) {
                    logger.error("RuntimeEvents", "Workflow event sink failed; continuing delivery", error, {
                        eventType: event.type,
                        nodeId: event.nodeId
                    });
                }
            }
        } finally {
            this.draining = false;
            if (this.queue.length === 0) {
                this.overflowReported = false;
            } else {
                void this.drain();
            }
        }
    }
}
