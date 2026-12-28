import {z} from "zod";

/**
 * Version 1 schema for a deployed workflow DTO.
 * 
 * This schema defines the client-facing deployed workflow contract that replaces
 * previously `any`-typed or DB-row imports. It is designed for backward
 * compatibility: v1 payloads remain readable by design, and later versions
 * add fields while preserving compatibility with older schemas.
 * 
 * @version 1.0.0 - Initial versioned schema family
 */
export const deployedWorkflowSchema = z.object({
    id: z.string().min(1),
    workflowId: z.string().min(1),
    name: z.string().min(1),
    isActive: z.boolean().default(true),
    private: z.boolean().default(true),
    status: z.enum(["pending", "running", "success", "failed"]),

    nodes: z.array(z.unknown()).optional(),
    edges: z.array(z.unknown()).optional(),

    userId: z.string().min(1),
    secretKey: z.string().optional(),

    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
});

/**
 * Inferred type from the v1 deployed workflow schema.
 * 
 * Users should import `DeployedWorkflowV1` rather than constructing the type manually.
 * This type guarantees a structured payload rather than a DB row or `any`.
 */
export type DeployedWorkflowV1 = z.infer<typeof deployedWorkflowSchema>;