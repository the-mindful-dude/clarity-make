import { createNode, buildSharedNodeSchema } from "@neuron/nodes-sdk";
import { BaseNodeConfig, getBaseConfig, NodeConfigSchema } from "@neuron/shared";

export interface DelayNodeConfig extends BaseNodeConfig {
    timeout?: { enabled: boolean; durationMs: number };
}

export const delayNode = createNode<DelayNodeConfig>({
    type: "Logic.Delay",

    template: {
        key: "delay",
        label: "Delay",
        description: `
            Pauses workflow execution for a specified duration. Useful for rate limiting,
            cooling down, or introducing intentional delays in workflow processing.
        `.trim(),
        category: "Logic",
        icon: "Clock",

        defaultConfig: {
            timeout: { enabled: true, durationMs: 1000 },
            ...getBaseConfig("Delay Node"),
        },
    },

    schema: {
        sections: [
            {
                id: "delay-settings",
                title: "Delay Configuration",
                description: "Configure how long execution should pause.",
                layout: "column",
                fields: [
                    {
                        id: "delay-duration",
                        type: "number",
                        path: "timeout.durationMs",
                        label: "Duration (milliseconds)",
                        required: true,
                        min: 1,
                        defaultValue: 1000,
                    },
                ],
            },
            ...buildSharedNodeSchema().slice(1),
        ],
    } satisfies NodeConfigSchema,
});
