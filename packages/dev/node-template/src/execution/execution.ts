import {NodeExecutorContext} from "@repo/shared";

export const executor = async ({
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