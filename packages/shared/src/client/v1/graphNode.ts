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
            }).¶»§q«^