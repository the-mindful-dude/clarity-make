import {z} from "zod";

/**
 * Version 1 schema for an execution log entry DTO.
 * 
 * This schema defines the client-facing execution log contract that replaces
 * previously `any`-typed or DB-row imports. It is designed for backward
 * compatibility: v1 payloads remain readable by design, and later versions
 * add fields while preserving compatibility with older schemas.
 * 
 * @version 1.0.0 - Initial versioned schema family
 */
export const executionLogSchema = z.object({
    id: z.string().min(1),
    executionId: z.string().min(1),
    workflowId: z.string().min(1),
    userId: z.string().min(1),

    nodeId: z.string().min(1),
    nodeType: z.string().min(1),
    nodeLabel: z.string().min(1),

    status: z.enum(["pending", "running", "success", "error"]),
    input: z.unknown(),
    output: z.unknown().optional(),
    error: z.string().optional(),

    startedAt: z.iso.datetime(),
    finishedAt: z.string().optional(),
    durationMs: z.number().int().optional(),

    order: z.number().int().default(0),

    createdAt: z.iso.datetime().optional(),
});

/**
 * Inferred type from the v1 execution log schema.
 * 
 * Users should import `ExecutionLogV1` rather than constructing the type manually.
 * This type guarantees a structured payload rather than a DB row or `any`.
 */
export type ExecutionLogV1 = z.infer<typeof executionLogSchema>;

/**
 * Narrows the execution log to its base shape without type-specific extensions.
 */
export type BaseExecutionLogV1 = ExecutionLogV1 extends {input: infer I; output: infer O} ? {input: I; output: O} : never;