import type {RuntimeCollaborators} from "../application/execute-workflow.use-case.js";
import type { RealtimeTransport } from "@repo/application/api";
import {DbVaultResolver} from "./DbVaultResolver.js";
import {DbWorkflowVariableSource} from "./DbWorkflowVariableSource.js";
import {WorkflowRealtimeEventSink} from "./WorkflowRealtimeEventSink.js";

/**
 * Concrete persistence and realtime collaborators bound at the API composition
 * root, keeping the runtime package free of infrastructure dependencies.
 */

export function createDefaultRuntimeCollaborators(
    userId: string,
    workflowId: string,
    realtimeTransport: RealtimeTransport
): RuntimeCollaborators {
    return {
        vault: new DbVaultResolver(userId),
        variables: new DbWorkflowVariableSource(),
        events: new WorkflowRealtimeEventSink(workflowId, realtimeTransport)
    };
}
