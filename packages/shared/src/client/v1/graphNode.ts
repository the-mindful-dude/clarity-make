import {z} from "zod";

/**
 * Version 1 schema for a workflow graph node.
 *
 * This schema defines the minimal structure required for a graph node to be
 * valid across the runtime, persistence, and wire contract layers. It replaces
 * the previously `any`-typed `config` field with a proper versioned schema.
 *
 * @version 1.0.0 - Initial versioned schema family
 */
export const graphNodeSchema = z.object({
    id: z.string().min(1),
    type: z.string().min(1),
    config: z.object({
        // Base config fields that are version-stable
        input: z.unknown().optional(),
        output: z.unknown().optional(),
        outputSchema: z.string().default(""),
        executionConfig: z.object({
            retry: z.object({
                enabled: z.boolean(),
                maxAttempts: z.number().int().positive(),
                delayMs: z.number().int().positive(),
                strategy: z.enum(["fixed", "exponential"]).optional(),
            }).optional(),
            timeout: z.object({
                enabled: z.boolean(),
                durationMs: z.number().int().positive(),
            }).optional(),
            compensationNodeId: z.string().min(1).optional(),
            errorHandling: z.object({
                continueOnError: z.boolean(),
                fallbackNodeId: z.string().optional(),
            }).optional(),
            async: z.object({
                enabled: z.boolean(),
                detach: z.boolean().optional(),
            }).optional(),
            cache: z.object({
                enabled: z.boolean(),
                ttlMs: z.number().int().positive(),
                key: z.string().optional(),
            }).optional(),
            rateLimit: z.object({
                enabled: z.boolean(),
                maxPerSecond: z.number().int().positive(),
            }).optional(),
            concurrency: z.object({
                limit: z.number().int().positive(),
            }).optional(),
            logging: z.object({
                enabled: z.boolean(),
                level: z.enum(["minimal", "verbose"]).optional(),
            }).optional(),
        }).optional(),
        // Node-type-specific config will be validated by downstream schemas
        // that consume the base node config (e.g., TriggerNodeConfig, LLMNodeConfig)
    }).optional(),
    position: z.object({
        x: z.number(),
        y: z.number(),
    }),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
});

/**
 * Inferred type from the v1 graph node schema.
 *
 * Users should import `GraphNodeV1` rather than constructing the type manually.
 * This type guarantees that the `config` field is a structured object rather than `any`.
 */
export type GraphNodeV1 = z.infer<typeof graphNodeSchema>;

/**
 * Narrows the config to the base config shape, stripping type-specific fields.
 *
 * This is useful when you need to pass a config value through the runtime
 * without knowing the exact node type, but still want type safety.
 */
export type GraphNodeBaseConfigV1 = NonNullable<GraphNodeV1["config"]>;
