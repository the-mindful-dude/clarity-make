import {NodeExecutorContext} from "@repo/shared";

export const integrationNodeExecutor = async ({
                                   nodeType,
                                   config,
                                   input,
                               }: NodeExecutorContext) => {

    return {
        success: true,
        error: null,
        output: {}
    }
}