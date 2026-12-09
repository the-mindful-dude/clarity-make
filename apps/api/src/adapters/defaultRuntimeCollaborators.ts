import type {RuntimeCollaborators} from "../application/execute-workflow.use-case.js";
import { createSupabaseRealtimeTransportAdapter } from "@repo/core/server";
import {DbVaultResolver} from "./DbVaultResolver.js";
import {DbWorkflowVariableSource} from "./DbWorkflowVariableSource.js";
import {WorkflowRealtimeEventSink} from "./WorkflowRealtimeEventSink.js";

/**
 * Concrete persistence and realtime collaborators bound at the API composition
 * root, keeping the runtime package free of infrastructure dependencies.
 */
const realtimeTransport = createSupabaseRealtimeTransportAdapter();

export function createDefaultRuntimeCollaborators(
    userId: string,
    workflowId: string
): RuntimeCollaborators {
    return {
        vault: new DbVaultResolver(userId),
        variables: new DbWorkflowVariableSource(),
        events: new WorkflowRealtimeEventSink(workflowId, realtimeTransport)
    };
}
