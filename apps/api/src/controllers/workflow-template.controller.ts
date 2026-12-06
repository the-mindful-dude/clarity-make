import type { Response } from "express";
import { logger } from "@neuron/shared";
import { createWorkflowTemplate, deleteWorkflowTemplate, getWorkflowById, getWorkflowTemplates, getWorkflowTemplateSnapshot, updateWorkflowTemplate } from "@neuron/db";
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
        if (body.isWorkspaceScoped !== undefined && typeof body.isWorkspaceScoped !== "boolean") {
            return res.status(400).json({ error: "Invalid workspace scope setting" });
        }
        if (body.workspaceIds !== undefined && (
            !Array.isArray(body.workspaceIds) || body.workspaceIds.some((id: unknown) => typeof id !== "string")
        )) {
            return res.status(400).json({ error: "Invalid workspace selection" });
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
            isWorkspaceScoped: body.isWorkspaceScoped === true,
            workspaceIds: Array.isArray(body.workspaceIds) ? body.workspaceIds : [],
        });
        return res.status(201).json(template);
    } catch (error) {
        if (error instanceof Error && error.message.includes("workspace")) {
            return res.status(400).json({ error: error.message });
        }
        logger.error("WorkflowTemplateController", "Create template error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}


export async function updateWorkflowTemplateController(req: AuthRequest, res: Response) {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });
        const body = req.body;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return res.status(400).json({ error: "Invalid template settings" });
        }
        if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim())) {
            return res.status(400).json({ error: "Template name is required" });
        }
        if (body.description !== undefined && body.description !== null && typeof body.description !== "string") {
            return res.status(400).json({ error: "Invalid template description" });
        }
        if (body.isWorkspaceScoped !== undefined && typeof body.isWorkspaceScoped !== "boolean") {
            return res.status(400).json({ error: "Invalid workspace scope setting" });
        }
        if (body.workspaceIds !== undefined && (
            !Array.isArray(body.workspaceIds) || body.workspaceIds.some((id: unknown) => typeof id !== "string")
        )) {
            return res.status(400).json({ error: "Invalid workspace selection" });
        }
        const templateId = Array.isArray(req.params.templateId)
            ? req.params.templateId[0]
            : req.params.templateId;
        if (!templateId) return res.status(400).json({ error: "Template ID is required" });
        const template = await updateWorkflowTemplate({
            userId,
            templateId,
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.description !== undefined ? { description: body.description } : {}),
            ...(body.isWorkspaceScoped !== undefined ? { isWorkspaceScoped: body.isWorkspaceScoped } : {}),
            ...(body.workspaceIds !== undefined ? { workspaceIds: body.workspaceIds } : {}),
        });
        if (!template) return res.status(404).json({ error: "Workflow template not found" });
        return res.status(200).json(template);
    } catch (error) {
        if (error instanceof Error && error.message.includes("workspace")) {
            return res.status(400).json({ error: error.message });
        }
        logger.error("WorkflowTemplateController", "Update template error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function deleteWorkflowTemplateController(req: AuthRequest, res: Response) {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });
        const templateId = Array.isArray(req.params.templateId)
            ? req.params.templateId[0]
            : req.params.templateId;
        if (!templateId) return res.status(400).json({ error: "Template ID is required" });
        const deleted = await deleteWorkflowTemplate(templateId, userId);
        if (!deleted) return res.status(404).json({ error: "Workflow template not found" });
        return res.status(204).send();
    } catch (error) {
        logger.error("WorkflowTemplateController", "Delete template error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}
