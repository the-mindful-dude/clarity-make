import { workflowBroadcast } from "@repo/application/server";
import type { RealtimeTransport } from "@repo/core";
import {logger} from "@repo/shared";
import type {DomainExecutionEvent, WorkflowEventSink} from "@repo/shared";
import {z} from "zod";
import {RealtimeExecutionProjector} from "../application/projectors/realtime-execution.projector.js";

import {NODE_EXECUTION_START, NODE_EXECUTION_SUCCESS, NODE_EXECUTION_ERROR} from "@repo/shared";

const nodeIdSchema = z.string().min(1).max(256);

/**
 * Boundary schema for events accepted from the runtime. Unknown event types,
 * missing node ids and extra fields are rejected before any transport call.
 * Wire contract literals are imported from @repo/shared to ensure a single
 * source of truth and preserve the frozen string values per T-111.
 */
const domainEventSchema = z.discriminatedUnion("type", [
    z.strictObject({type: z.literal("node.started"), nodeId: nodeIdSchema}),
    z.strictObject({type: z.literal("node.succeeded"), nodeId: nodeIdSchema, output: z.unknown().optional()}),
    z.strictObject({type: z.literal("node.failed"), nodeId: nodeIdSchema, error: z.unknown().optional()})
]);

/** The projected frame must still match the frozen wire contract before send. */
const wirePayloadSchema = z.discriminatedUnion("type", [
    z.strictObject({type: z.literal(NODE_EXECUTION_START), nodeId: nodeIdSchema}),
    z.strictObject({
        type: z.literal(NODE_EXECUTION_SUCCESS),
        nodeId: nodeIdSchema,
        output: z.unknown().optional()
    }),
    z.strictObject({
        type: z.literal(NODE_EXECUTION_ERROR),
        nodeId: nodeIdSchema,
        error: z.unknown().optional()
    })
]);

function describeEventType(event: unknown): string {
    if (event === null || typeof event !== "object" || !("type" in event)) return "unknown";
    return typeof event.type === "string" ? event.type : "unknown";
}

/**
 * Maps domain execution events onto the frozen realtime wire contract:
 * channel `workflow_<runId>`, event `workflow_action`, payload `{ type, ... }`.
 * The existing editor action string values are reused so no UI consumer
 * changes are required.
 */
export class WorkflowRealtimeEventSink implements WorkflowEventSink {
    private readonly dispatch: (type: string, payload: object) => Promise<void>;

    constructor(workflowId: string, transport: RealtimeTransport) {
        this.dispatch = workflowBroadcast(transport, workflowId).dispatch;
    }

    async emit(event: DomainExecutionEvent): Promise<void> {
        const validated = domainEventSchema.safeParse(event);
        if (!validated.success) {
            logger.warn("WorkflowRealtimeEventSink", "Dropped malformed realtime event", {
                eventType: describeEventType(event),
                reason: "invalid domain event"
            });
            return;
        }

        const payload = RealtimeExecutionProjector.toWirePayload(validated.data);
        if (!payload) return;

        // Validation happens before dispatch: workflowBroadcast opens the
        // Supabase channel inside dispatch, so no wire interaction may precede it.
        if (!wirePayloadSchema.safeParse(payload).success) {
            logger.warn("WorkflowRealtimeEventSink", "Dropped malformed realtime event", {
                eventType: validated.data.type,
                reason: "invalid wire payload"
            });
            return;
        }

        await this.dispatch(payload.type, payload);
    }
}
