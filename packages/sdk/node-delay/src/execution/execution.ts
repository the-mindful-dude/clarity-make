import { NodeExecutor, NodeExecutorContext, ExecutorOutput } from "@repo/shared";

export const delayNodeExecutor: NodeExecutor = async ({
    config,
}: NodeExecutorContext): Promise<ExecutorOutput> => {
    const durationMs = (config as any)?.timeout?.durationMs ?? 1000;

    await new Promise(resolve => setTimeout(resolve, durationMs));

    return {
        success: true,
        output: null,
    };
};
