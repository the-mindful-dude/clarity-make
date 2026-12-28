import {z} from "zod";

/**
 * Version 1 schema for a workflow DTO.
 * 
 * This schema defines the client-facing workflow contract that replaces
 * previously `any`-typed or DB-row imports. It is designed for backward
 * compatibility: v1 payloads remain readable by design, and later versions
 * add fields while preserving compatibility with older schemas.
 * 
 * @version 1.0.0 - Initial versioned schema family
 */
export const workflowSchema = z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    userId: z.string().optional(),
    workspaceId: z.string().nullable().optional(),
    description: z.string().optional(),
    isActive: z.boolean().default(true),
    status: z.enum(["draft", "active", "archived"]).default("draft"),
    runs: z.number().int().default(0),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    // Node and edge definitions for the graph
    nodes: z.array(z.object({
        id: z.string().min(1),
        type: z.string().min(1),
        config: z.unknown(),
        position: z.object({x: z.number(), y: z.number()}),
    })).optional(),
    edges: z.array(z.object({
        id: z.string().optional(),
        source: z.string().min(1),
        target: z.string().min(1),
        sourceHandle: z.string().optional(),
        targetHandle: z.string().optional(),
    })).optional(),
});

/**
 * Inferred type from the v1 workflow schema.
 * 
 * Users should import `WorkflowV1` rather than constructing the type manually.
 * This type guarantees a structured payload rather than a DB row or `any`.
 */
export type WorkflowV1 = z.infer<typeof workflowSchema>;

/**
 * Narrows the workflow to its base shape without type-specific extensions.
 */
export type BaseWorkflowV1 = WorkflowV1 extends {nodes: infer N; edges: infer E} ? {nodes: N; edges: E} : never;
/** Create input accepted by the workflow API. */
export type NewWorkflowV1 = Partial<WorkflowV1> & Pick<WorkflowV1, "name">;
