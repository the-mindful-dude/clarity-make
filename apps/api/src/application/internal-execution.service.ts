import {logger} from "@neuron/shared";
import {sharedExecutionPool, type ExecutionPool} from "@neuron/runtime";
import {HttpExecutionProjector} from "./projectors/http-execution.projector.js";
import type {ExecuteWorkflowFn} from "./deployed-execution.service.js";

export interface InternalExecutionDeps {
    executeWorkflow: ExecuteWorkflowFn;
    createExecution: (input: {workflowId: string; userId: string}) => Promise<{id: string} | null | undefined>;
    updateExecutionStatus: (
        params: {executionId: string; userId: string; status: "success" | "failed"; result?: any},
        workflowId?: string
    ) => Promise<any>;
}

export interface InternalExecutionCommand {
    workflowId: string;
    userId: string;
    graph: {nodes: any[]; edges: any[]};
    request: any;
}

export class InternalExecutionService {
    constructor(
        private readonly deps: InternalExecutionDeps,
        private readonly pool: ExecutionPool = sharedExecutionPool
    ) {}

    async start(command: InternalExecutionCommand) {
        const execution = await this.deps.createExecution({
            workflowId: command.workflowId,
            userId: command.userId,
        });

        if (!execution) {
            return {ok: false as const, reason: "execution_create_failed" as const};
        }

        try {
            this.pool.submit(execution.id, async signal => {
                try {
                    const finalContext = await this.deps.executeWorkflow({
                        executionId: execution.id,
                        workflowId: command.workflowId,
                        graph: command.graph,
                        userId: command.userId,
                        request: command.request,
                        signal,
                    });
                    await this.deps.updateExecutionStatus({
                        executionId: execution.id,
                        status: "success",
                        userId: command.userId,
                        result: finalContext,
                    }, command.workflowId);
                    return finalContext;
                } catch (err: any) {
                    logger.error("InternalExecution", "Workflow execution failed", err, {
                        workflowId: command.workflowId,
                        executionId: execution.id,
                    });
                    await this.deps.updateExecutionStatus({
                        executionId: execution.id,
                        status: "failed",
                        userId: command.userId,
                        result: err?.message ?? String(err),
                    }, command.workflowId);
                    throw err;
                }
            }, {
                deadlineMs: this.executionDeadlineMs()
            });
        } catch (err: any) {
            if (err?.name === "ExecutionPoolFullError") {
                await this.deps.updateExecutionStatus({
                    executionId: execution.id,
                    status: "failed",
                    userId: command.userId,
                    result: "Execution pool is full",
                }, command.workflowId);
                return {ok: false as const, reason: "execution_pool_full" as const};
            }
            throw err;
        }

        return {ok: true as const, executionId: execution.id};
    }

    private executionDeadlineMs(): number {
        const configured = Number(process.env.WORKFLOW_EXECUTION_TIMEOUT_MS ?? 300_000);
        return Number.isSafeInteger(configured) && configured > 0 ? configured : 300_000;
    }

    cancel(executionId: string, reason?: string): boolean {
        return this.pool.cancel(executionId, reason);
    }

    projectAccepted(res: any, workflowId: string) {
        return HttpExecutionProjector.projectInternalAccepted(res, workflowId);
    }
}
