import { apiApplication } from "../composition/providers.js";
import type {Request, Response} from "express";
import {logger} from "@repo/shared";
import { saveWorkflowGraph } from "@repo/db";
import {saveGlobalVariables} from "@repo/db";
import { getExecutionsByWorkflow } from "@repo/db";
import { createExecution, updateExecutionStatus } from "../adapters/executionRepository.js";
import {AuthRequest} from "./execution.controller";
import {executeWorkflow} from "@/composition/executeWorkflow";
import {InternalExecutionService} from "../application/index.js";

// POST /api/workflows
export const createWorkflowController = async (req: AuthRequest, res: Response) => {
    try {
        logger.info("WorkflowController", "Creating workflow...");
        const user = req.user;

        if (!user) {
            return res.status(401).json({
                error: "Unauthorized",
            });
        }

        const body = req.body;
        if (!body || typeof body !== "object" || Array.isArray(body)
            || typeof body.name !== "string" || body.name.trim().length === 0) {
            return res.status(400).json({ error: "Name is required" });
        }
        if ((body.description !== undefined && body.description !== null
                && typeof body.description !== "string")
            || (body.workspaceId !== undefined && body.workspaceId !== null
                && typeof body.workspaceId !== "string")) {
            return res.status(400).json({ error: "Invalid workflow fields" });
        }

        // Only explicit workflow fields are accepted. Ownership is derived
        // exclusively from the authenticated session, never the request body.
        if (body.templateId !== undefined && typeof body.templateId !== "string") {
            return res.status(400).json({ error: "Invalid workflow template" });
        }
        const workflow = typeof body.templateId === "string" && body.templateId.length > 0
            ? await apiApplication.workflows.createFromTemplate({
                name: body.name.trim(),
                userId: user.id,
                templateId: body.templateId,
                ...(typeof body.description === "string" ? { description: body.description } : {}),
                ...(typeof body.workspaceId === "string" ? { workspaceId: body.workspaceId } : {}),
            })
            : await apiApplication.workflows.create({
                name: body.name.trim(),
                userId: user.id,
                ...(typeof body.description === "string" ? { description: body.description } : {}),
                ...(typeof body.workspaceId === "string" ? { workspaceId: body.workspaceId } : {}),
            });
        return res.status(201).json(workflow);
    } catch (error) {
        if (error instanceof Error && error.message === "Workspace not found or unauthorized") {
            return res.status(404).json({ error: "Workspace not found" });
        }
        if (error instanceof Error && error.message === "Workflow template not found") {
            return res.status(404).json({ error: "Workflow template not found" });
        }
        if (error instanceof Error && error.message === "Workflow template is not available in the selected workspace") {
            return res.status(403).json({ error: error.message });
        }

        logger.error("WorkflowController", "Create Workflow Error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
};

export async function duplicateWorkflowController(req: AuthRequest, res: Response) {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });
        const workflowId = req.params.workflowId;
        if (!workflowId) return res.status(400).json({ error: "Workflow ID is required" });
        const name = req.body?.name;
        if (name !== undefined && (typeof name !== "string" || !name.trim())) {
            return res.status(400).json({ error: "Invalid workflow name" });
        }
        const duplicated = await apiApplication.workflows.duplicate({
            workflowId,
            userId,
            ...(typeof name === "string" ? { name } : {}),
        });
        return res.status(201).json(duplicated);
    } catch (error) {
        if (error instanceof Error && error.message === "Workflow not found or unauthorized") {
            return res.status(404).json({ error: "Workflow not found" });
        }
        logger.error("WorkflowController", "Duplicate Workflow Error", error);
        return res.status(500).json({ error: "Unable to duplicate workflow" });
    }
}

// get full workflow state
export async function getWorkflowFullStateController(
    req: AuthRequest,
    res: Response
) {
    try {
        const userId = req.user.id;

        // 2️⃣ Params
        const { workflowId } = req.params as { workflowId: string };

        if (!workflowId) {
            return res.status(400).json({
                error: "Workflow ID is required",
            });
        }

        // 3️⃣ Fetch everything in parallel (IMPORTANT)
        const [graphState, executions] = await Promise.all([
            apiApplication.workflows.getGraphState({ workflowId, userId }),
            getExecutionsByWorkflow(userId, workflowId),
        ]);

        // 4️⃣ Response
        return res.status(200).json({
            graph: graphState.graph,
            globalVariables: graphState.globalVariables,
            executions,
        });

    } catch (error: any) {
        logger.error("WorkflowController", "Get Workflow Full State Error", error);

        if (error.message === "Workflow not found or unauthorized") {
            return res.status(404).json({
                error: error.message,
            });
        }

        return res.status(500).json({
            error: "Internal server error",
        });
    }
}


// GET /api/workflows
export const getWorkflowController = async (req: AuthRequest, res: Response) => {
    try {
        const user = req.user;

        if (!user) {
            return res.status(401).json({
                error: "Unauthorized",
            });
        }

        const workflows = await apiApplication.workflows.listByUser(user.id);

        // 3. Check for Data Existence
        if (!workflows || workflows.length === 0) {
            // THE CRITICAL RETURN: If this is missing, the code below still runs!
            return res.status(404).json({ message: "No workflows found" });
        }

        // 5. Final Successful Response
        return res.json({ data: workflows });

    } catch (error) {
        logger.error("WorkflowController", "Controller Error", error);

        // Final Safety Check: Don't try to send a 500 if we already sent a 401/404
        if (!res.headersSent) {
            return res.status(500).json({ message: "Internal Server Error" });
        }
    }
};


export async function deleteWorkflowController(req: AuthRequest, res: Response){
    try {
        const user = req.user;
        const workflowId = req.params.workflowId;

        if (!workflowId){
            return res.status(401).json({
                error: "Workflow Id must be provided in params",
            });
        }

        if (!user) {
            return res.status(401).json({
                error: "Unauthorized",
            });
        }

       await apiApplication.workflows.delete({ workflowId, userId: user.id });

        return res.json({ success: true, message: "Workflow deleted successfully" });
    } catch (error) {
        logger.error("WorkflowController", "Controller Error", error);

        // Final Safety Check: Don't try to send a 500 if we already sent a 401/404
        if (!res.headersSent) {
            return res.status(500).json({ message: "Internal Server Error" });
        }
    }
}


export async function fetchWorkflowGraphController(
    req: AuthRequest,
    res: Response
) {
    logger.debug("WorkflowController", "fetching workflow graph...");
    try {
        const userId = req.user?.id;

        if (!userId) {
            return res.status(401).json({
                error: "Unauthorized",
            });
        }

        // Get workflowId from params
        const { workflowId } = req.params as any;

        if (!workflowId) {
            return res.status(400).json({
                error: "Workflow ID is required",
            });
        }

        // Graph
        const graphState = await apiApplication.workflows.getGraphState({ workflowId, userId });

        return res.status(200).json({
            graph: graphState.graph,
            globalVariables: graphState.globalVariables,
        });
    } catch (error: any) {
        logger.error("WorkflowController", "Fetch Workflow Graph Error", error);

        if (error.message === "Workflow not found or unauthorized") {
            return res.status(404).json({
                error: error.message,
            });
        }

        return res.status(500).json({
            error: "Internal server error",
        });
    }
}


export async function saveWorkflowGraphController(
    req: AuthRequest,
    res: Response
) {
    try {
        logger.info("WorkflowController", "Saving Graph...");
        const userId = req.user?.id;

        if (!userId) {
            return res.status(401).json({
                error: "Unauthorized",
            });
        }

        // 3️⃣ Get workflowId
        const { workflowId } = req.params as any;

        if (!workflowId) {
            return res.status(400).json({
                error: "Workflow ID is required",
            });
        }

        const graph = req.body?.graph;
        const nodes = graph?.nodes || [];
        const edges = graph?.edges || [];
        const globalVariables = req.body?.globalVariables || [];

        if (!Array.isArray(nodes) || !Array.isArray(edges) || !Array.isArray(globalVariables)) {
            return res.status(400).json({
                error: "Invalid graph format",
            });
        }

        // 5️⃣ Save graph
        const result = await saveWorkflowGraph({
            workflowId,
            userId,
            nodesData: nodes,
            edgesData: edges,
        });

        const variables = await saveGlobalVariables(workflowId, globalVariables);

        return res.status(200).json({
            message: "Graph saved successfully",
            result,
            variables,
        });
    } catch (error: any) {
        logger.error("WorkflowController", "Save Workflow Graph Error", error);

        if (error.message === "Workflow not found or unauthorized") {
            return res.status(404).json({
                error: error.message,
            });
        }

        return res.status(500).json({
            error: "Internal server error",
        });
    }
}



export async function addNodeController(
    req: AuthRequest,
    res: Response
) {
    try {
        const userId = req.user?.id;

        if (!userId) {
            return res.status(401).json({
                error: "Unauthorized",
            });
        }

        const { workflowId } = req.params as any;

        if (!workflowId) {
            return res.status(400).json({
                error: "Workflow ID is required",
            });
        }

        const { node } = req.body;

        if (!node || !node.id || !node.type || !node.position) {
            return res.status(400).json({
                error: "Invalid node payload",
            });
        }

        const insertedNode = await apiApplication.workflows.addNode({
            workflowId,
            userId,
            node,
        });

        return res.status(201).json(insertedNode);
    } catch (error) {
        if (error instanceof Error && error.message === "Workflow not found or unauthorized") {
            return res.status(404).json({ error: error.message });
        }

        logger.error("WorkflowController", "Add Node Error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

// POST /api/workflows/:id/execute
export const executeWorkflowController = async (req: AuthRequest, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
        return res.status(401).json({
            error: "Unauthorized",
        });
    }

    const { workflowId } = req.params as any;

    const graphSnapshot = await apiApplication.workflows.getGraph({ workflowId, userId });
    // Runtime execution collaborators accept mutable graph arrays. Keep the
    // facade's shared graph DTO immutable and copy the collections at this boundary.
    const graph = {
        nodes: [...graphSnapshot.nodes],
        edges: [...graphSnapshot.edges],
    };

    // Same orchestration entry as deployed execution; the projector below owns
    // the 202 response while completion is projected by the service.
    const service = new InternalExecutionService({
        executeWorkflow,
        createExecution,
        updateExecutionStatus
    });

    const started = await service.start({
        workflowId,
        userId,
        graph,
        request: req
    });

    if (!started.ok) {
        const isPoolFull = started.reason === "execution_pool_full";
        return res.status(isPoolFull ? 503 : 500).json({
            success: false,
            error: "Execution Error",
            message: isPoolFull ? "Execution capacity is currently full. Retry shortly." : "Fail to create execution.",
        });
    }

    return service.projectAccepted(res, workflowId);
}


// PATCH /api/workflows/:workflowId — metadata only; ownership is always session-derived.
export const updateWorkflowMetadataController = async (req: AuthRequest, res: Response) => {
    try {
        const user = req.user;
        if (!user) return res.status(401).json({ error: "Unauthorized" });

        const { workflowId } = req.params as { workflowId: string };
        const body = req.body;
        if (!workflowId || !body || typeof body !== "object" || Array.isArray(body)) {
            return res.status(400).json({ error: "Invalid workflow update" });
        }

        const updates: {
            name?: string;
            description?: string | null;
            status?: "draft" | "active" | "archived";
            isActive?: boolean;
        } = {};
        if (body.name !== undefined) {
            if (typeof body.name !== "string" || !body.name.trim()) {
                return res.status(400).json({ error: "Workflow name is required" });
            }
            updates.name = body.name.trim();
        }
        if (body.description !== undefined) {
            if (body.description !== null && typeof body.description !== "string") {
                return res.status(400).json({ error: "Invalid workflow description" });
            }
            updates.description = body.description;
        }
        if (body.status !== undefined) {
            if (!["draft", "active", "archived"].includes(body.status)) {
                return res.status(400).json({ error: "Invalid workflow status" });
            }
            updates.status = body.status;
        }
        if (body.isActive !== undefined) {
            if (typeof body.isActive !== "boolean") return res.status(400).json({ error: "Invalid active state" });
            updates.isActive = body.isActive;
        }
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ error: "No supported workflow fields provided" });
        }

        const workflow = await apiApplication.workflows.updateMetadata({ workflowId, userId: user.id, updates });
        if (!workflow) return res.status(404).json({ error: "Workflow not found" });
        return res.status(200).json(workflow);
    } catch (error) {
        logger.error("WorkflowController", "Update Workflow Metadata Error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
};
