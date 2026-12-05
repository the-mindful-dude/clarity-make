import {z} from "zod";

/**
 * Version 1 schema for an execution DTO.
 * 
 * This schema defines the client-facing execution contract that replaces
 * previously `any`-typed or DB-row imports. It is designed for backward
 * compatibility: v1 payloads remain readable by design, and later versions
 * add fields while preserving compatibility with older schemas.
 * 
 * @version 1.0.0 - Initial versioned schema family
 */
export const executionSchema = z.object({
    id: z.string().min(1),
    workflowId: z.string().min(1),
    userId: z.string().min(1),

    workflowVersionId: z.string().optional(),

    status: z.enum(["pending", "running", "success", "failed"]),
    startedAt: z.iso.datetime(),
    finishedAt: z.string().optional(),

    result: z.unknown().optional(),
});

/**
 * Inferred type from the v1 execution schema.
 * 
 * Users should import `ExecutionV1` rather than constructing the type manually.
 * This type guarantees a structured payload rather than a DB row or `any`.
 */
export type ExecutionV1 = z.infer<typeof executionSchema>;

/**
 * Narrows the execution to its base shape without type-specific extensions.
 */
export type BaseExecutionV1 = ExecutionV1 extends {result: infer R} ? {result: R} : never;