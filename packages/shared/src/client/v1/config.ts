import {z} from "zod";

/**
 * Version 1 schema for a node configuration object.
 * 
 * Replaces the previously `any`-typed config fields with a structured,
 * versioned schema that can be validated at boundaries.
 * 
 * @version 1.0.0 - Initial versioned schema family
 */
export const nodeConfigSchema = z.object({
    // Base fields from ContextRegistrationSettings
    persistToContext: z.boolean(),
    contextNodeId: z.string(),
    alias: z.string(),

    // Base fields from NodeMetaType
    meta: z.object({
        label: z.string().min(1),
        description: z.string(),
    }),

    // Core config fields that were previously `any`
    input: z.unknown(),
    output: z.unknown(),
    outputSchema: z.string().default(""),

    // Unified execution settings
    executionConfig: z.object({
        retry: z.object({
            enabled: z.boolean(),
            maxAttempts: z.number().int().positive(),
            delayMs: z.number().int().positive(),
            strategy: z.enum(["fixed", "exponential"]),
        }),
        timeout: z.object({
            enabled: z.boolean(),
            durationMs: z.number().int().positive(),
        }),
        errorHandling: z.object({
            continueOnError: z.boolean(),
            fallbackNodeId: z.string().optional(),
            compensationNodeId: z.string().min(1).optional(),
        }),
        async: z.object({
            enabled: z.boolean(),
            detach: z.boolean(),
        }),
        cache: z.object({
            enabled: z.boolean(),
            ttlMs: z.number().int().positive(),
            key: z.string().optional(),
        }),
        rateLimit: z.object({
            enabled: z.boolean(),
            maxPerSecond: z.number().int().positive(),
        }),
        concurrency: z.object({
            limit: z.number().int().positive(),
        }),
        logging: z.object({
            enabled: z.boolean(),
            level: z.enum(["minimal", "verbose"]),
        }),
    }),
});

/**
 * Inferred type from the v1 node config schema.
 */
export type NodeConfigV1 = z.infer<typeof nodeConfigSchema>;

/**
 * Narrows config to its base shape without type-specific extensions.
 */
export type BaseNodeConfigV1 = NodeConfigV1 extends {executionConfig: infer C} ? C : never;