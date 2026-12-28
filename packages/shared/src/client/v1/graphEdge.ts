import {z} from "zod";

/**
 * Version 1 schema for a workflow graph edge.
 * 
 * Defines the minimal structure for a graph edge, replacing the previously
 * `any`-typed `config` field with a proper versioned schema.
 * 
 * @version 1.0.0 - Initial versioned schema family
 */
export const graphEdgeSchema = z.object({
    id: z.string().optional(),
    source: z.string().min(1),
    target: z.string().min(1),
    sourceHandle: z.string().optional(),
    targetHandle: z.string().optional(),
    config: z.object({
        // Edge config fields - currently minimal, extend as needed
    }).optional(),
});

/**
 * Inferred type from the v1 graph edge schema.
 */
export type GraphEdgeV1 = z.infer<typeof graphEdgeSchema>;

/**
 * Narrows the edge config to its base shape.
 */
export type BaseEdgeConfigV1 = GraphEdgeV1 extends {config: infer C} ? C : never;