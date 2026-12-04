import type { Response } from "express";
import { logger } from "@neuron/shared";
import { createWorkflowTemplate, getWorkflowById, getWorkflowTemplates, getWorkflowTemplateSnapshot } from "@neuron/db";
import type { AuthRequest } from "./execution.controller";

export async function listWorkflowTemplatesController(req: AuthRequest, res: Response) {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });
        const templates = await getWorkflowTemplates(userId);
        return res.status(200).json({ data: templates });
    } catch (error) {
        logger.error("WorkflowTemplateController", "List templates error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function createWorkflowTemplateController(req: AuthRequest, res: Response) {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });
        const body = req.body;
        if (!body || typeof body !== "object" || Array.isArray(body)
            || typeof body.workflowId !== "string"
            || typeof body.name !== "string" || !body.name.trim()) {
            return res.status(400).json({ error: "A name and workflow are required" });
        }
        if (body.snapshot !== undefined && (
            !body.snapshot || typeof body.snapshot !== "object"
            || !body.snapshot.graph || typeof body.snapshot.graph !== "object"
            || !body.snapshot.graph.nodes || typeof body.snapshot.graph.nodes !== "object"
            || !body.snapshot.graph.edges || typeof body.snapshot.graph.edges !== "object"
            || !body.snapshot.globalVariables || typeof body.snapshot.globalVariables !== "object"
        )) {
            return res.status(400).json({ error: "Invalid workflow template snapshot" });
        }
        const workflow = await getWorkflowById(body.workflowId, userId);
        if (!workflow) return res.status(404).json({ error: "Workflow not found" });
        const snapshot = body.snapshot ?? await getWorkflowTemplateSnapshot({
            workflowId: body.workflowId,
            userId,
        });
        const template = await createWorkflowTemplate({
            userId,
            workflowId: body.workflowId,
            name: body.name.trim(),
            description: typeof body.description === "string" ? body.description : undefined,
            snapshot,
        });
        return res.status(201).json(template);
    } catch (error) {
        logger.error("WorkflowTemplateController", "Create template error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}
