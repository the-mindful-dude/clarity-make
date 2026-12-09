import { nodeExecutors } from "@repo/nodes/server";
import { realtimeTransport } from "./providers.js";
import { createDefaultRuntimeCollaborators } from "../adapters/defaultRuntimeCollaborators.js";
import {
    ExecuteWorkflowUseCase,
    type ExecuteWorkflowCommand,
    type WorkflowExecutionResult,
} from "../application/execute-workflow.use-case.js";

/**
 * Application composition root: bind concrete node executors and infrastructure
 * adapters once at the API boundary, keeping @repo/runtime framework-agnostic.
 */
export async function executeWorkflow(
    command: ExecuteWorkflowCommand
): Promise<WorkflowExecutionResult> {
    const useCase = new ExecuteWorkflowUseCase({
        collaborators: createDefaultRuntimeCollaborators(
            command.userId,
            command.workflowId,
            realtimeTransport
        ),
        executors: nodeExecutors,
    });

    return useCase.execute(command);
}
