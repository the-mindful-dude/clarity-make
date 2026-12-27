import {logger} from "@neuron/shared";
import {ExecutionPool} from "@neuron/runtime";
import {HttpExecutionProjector} from "./projectors/http-execution.projector.js";
import type {ExecuteWorkflowFn} from "./deployed-execution.service.js";

export interface InternalExecutionDeps {
    executeWorkflow: ExecuteWorkflowFn;
    createExecution: (input: {workflowId: string; userId: string}) => Promise<{id: string} | null | undefined>;
    updateExecutionStatus: (
        params: {executionId: string; userId: string; status: "running" | "success" | "failed" | "timeout" | "cancelled"; result?: any},
        workflowId?: string
    ) => Promise<any>;
}

export interface InternalExecutionCommand {
    workflowId: string;
    userId: string;
    graph: {nodes: any[]; edges: any[]};
    request: any;
}

function positiveEnvInteger(name: string, fallback: number): number {
    const value = Number(process.env[name] ?? fallback);
    return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

const sharedExecutionPool = new ExecutionPool({
    maxConcurrentExecutions: positiveEnvInteger("WORKFLOW_MAX_CONCURRENT_EXECUTIONS", 4),
    maxQueuedExecutions: positiveEnvInteger("WORKFLOW_MAX_QUEUED_EXECUTIONS", 100),
    maxDeadLetters: positiveEnvInteger("WORKFLOW_MAX_DEAD_LETTERS", 100),
});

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
            const handle = this.pool.submit(execution.id, async signal => {
                await this.deps.updateExecutionStatus({
                    executionId: execution.id,
                    status: "running",
                    userId: command.userId,
                }, command.workflowId);
                return this.deps.executeWorkflow({
                executionId: execution.id,
                workflowId: command.workflowId,
                graph: command.graph,
                userId: command.userId,
                request: command.request,
                signal,
                });
            }, {
                deadlineMs: this.executionDeadlineMs()
            });

            // Persist terminal state for both queued and running jobs, including
            // deadlines that expire before the task is admitted by the pool.
            void handle.result()
                .then(async finalContext => {
                    await this.deps.updateExecutionStatus({
                        executionId: execution.id,
                        status: "success",
                        userId: command.userId,
                        result: finalContext,
                    }, command.workflowId);
                })
                .catch(async err => {
                    const poolStatus = handle.status();
                    const status = poolStatus === "timeout"
                        ? "timeout" as const
                        : poolStatus === "cancelled"
                            ? "cancelled" as const
                            : "failed" as const;
                    logger.error("InternalExecution", "Workflow execution did not complete successfully", err, {
                        workflowId: command.workflowId,
                        executionId: execution.id,
                        status,
                    });
                    try {
                        await this.deps.updateExecutionStatus({
                            executionId: execution.id,
                            status,
                            userId: command.userId,
                            result: err instanceof Error ? err.message : String(err),
                        }, command.workflowId);
                    } catch (statusError) {
                        logger.error("InternalExecution", "Failed to persist terminal execution status", statusError, {
                            workflowId: command.workflowId,
                            executionId: execution.id,
                            status,
                        });
                    }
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
