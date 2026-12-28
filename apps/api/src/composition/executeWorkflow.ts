import { nodeExecutors } from "@neuron/nodes/server";
import { createDefaultRuntimeCollaborators } from "../adapters/defaultRuntimeCollaborators.js";
import {
    ExecuteWorkflowUseCase,
    type ExecuteWorkflowCommand,
    type WorkflowExecutionResult,
} from "../application/execute-workflow.use-case.js";

/**
 * Application composition root: bind concrete node executors and infrastructure
 * adapters once at the API boundary, keeping @neuron/runtime framework-agnostic.
 */
export async function executeWorkflow(
    command: ExecuteWorkflowCommand
): Promise<WorkflowExecutionResult> {
    const useCase = new ExecuteWorkflowUseCase({
        collaborators: createDefaultRuntimeCollaborators(
            command.userId,
            command.workflowId
        ),
        executors: nodeExecutors,
    });

    return useCase.execute(command);
}
