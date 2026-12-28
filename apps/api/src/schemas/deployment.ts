import { z } from "zod";

const MAX_NODES = 500;
const MAX_EDGES = 2_000;

const nodeSchema = z.looseObject({
    id: z.string().min(1).refine(
        (id) => !["__proto__", "constructor", "prototype"].includes(id),
        {message: "Node ID is reserved"},
    ),
    type: z.string().min(1),
    config: z.record(z.string(), z.unknown()).optional(),
});

const edgeSchema = z.looseObject({
    id: z.string().min(1),
    source: z.string().min(1),
    target: z.string().min(1),
});

/**
 * Canonical graph contract shared by deployment writes and persisted reads.
 * Graph objects remain loose to preserve editor metadata while bounding and
 * validating every field the execution engine relies on.
 */
export const deploymentGraphSchema = z.object({
    nodes: z.array(nodeSchema).min(1).max(MAX_NODES),
    edges: z.array(edgeSchema).max(MAX_EDGES),
}).superRefine((graph, ctx) => {
    const nodeIds = new Set<string>();
    graph.nodes.forEach((node, index) => {
        if (nodeIds.has(node.id)) {
            ctx.addIssue({
                code: "custom",
                path: ["nodes", index, "id"],
                message: "Node IDs must be unique within a workflow graph",
            });
        }
        nodeIds.add(node.id);
    });

    graph.edges.forEach((edge, index) => {
        if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
            ctx.addIssue({
                code: "custom",
                path: ["edges", index],
                message: "Edge references a node that is not part of the graph",
            });
        }
    });
});

/** Boundary validation for a workflow deployment request body. */
export const deployPayloadSchema = z
    .object({
        name: z.string().min(1).max(200).optional(),
        workflowVersionNumber: z.number().int().positive().optional(),
        runtimeProviderId: z.string().trim().min(1).max(128).optional(),
        private: z.boolean().default(true),
        secretKey: z.string().min(1).max(4096).optional(),
        nodes: z.array(nodeSchema).min(1).max(MAX_NODES),
        edges: z.array(edgeSchema).max(MAX_EDGES).default([]),
    })
    .superRefine((payload, ctx) => {
        if ((payload.workflowVersionNumber === undefined) !== (payload.runtimeProviderId === undefined)) {
            ctx.addIssue({
                code: "custom",
                path: ["workflowVersionNumber"],
                message: "Workflow version and runtime provider must be supplied together",
            });
        }
        if (payload.private && !payload.secretKey) {
            ctx.addIssue({
                code: "custom",
                path: ["secretKey"],
                message: "A secret key is required for a private deployment",
            });
        }

        const graphResult = deploymentGraphSchema.safeParse({nodes: payload.nodes, edges: payload.edges});
        if (!graphResult.success) {
            for (const issue of graphResult.error.issues) {
                ctx.addIssue({
                    code: "custom",
                    path: issue.path,
                    message: issue.message,
                });
            }
        }
    });

export type DeployPayload = z.infer<typeof deployPayloadSchema>;
export type DeploymentGraph = z.infer<typeof deploymentGraphSchema>;
