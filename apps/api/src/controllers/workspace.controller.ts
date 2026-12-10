import { apiApplication } from "../composition/providers.js";
import { Response } from "express";
import {logger} from "@repo/shared";
import { AuthRequest } from "./execution.controller";
import { getWorkspacesByUser } from "@repo/db";

export async function createWorkspaceController(req: AuthRequest, res: Response) {
    try {
        logger.info("WorkspaceController", "Creating new workspace...");
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });

        const { name, description } = req.body;
        if (!name) return res.status(400).json({ error: "Name is required" });

        const workspace = await apiApplication.workspaces.create({ userId, name, description });
        return res.status(201).json(workspace);
    } catch (error: any) {
        logger.error("WorkspaceController", "Create Workspace Error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function getWorkspacesController(req: AuthRequest, res: Response) {
    try {
        logger.info("WorkspaceController", "Loading Workspaces...");
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });

        const workspaces = await getWorkspacesByUser(userId);
        return res.status(200).json({ data: workspaces });
    } catch (error: any) {
        logger.error("WorkspaceController", "Get Workspaces Error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function getWorkspacesWithWorkflowsController(req: AuthRequest, res: Response) {
    try {
        logger.info("WorkspaceController", "Loading Workspaces and workflows...");
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });

        const [workspaces, workflows] = await Promise.all([
            getWorkspacesByUser(userId),
            apiApplication.workflows.listByUser(userId)
        ])

        return res.status(200).json({ workspaces, workflows });
    } catch (error: any) {
        logger.error("WorkspaceController", "Get Workspaces Error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function updateWorkspaceController(req: AuthRequest, res: Response) {
    try {
        logger.info("WorkspaceController", "Updating Workspace...");
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });

        const { id } = req.params as any;
        const body = req.body ?? {};
        const data: { name?: string; description?: string | null } = {};
        if (typeof body.name === "string") data.name = body.name;
        if (typeof body.description === "string" || body.description === null) data.description = body.description;
        const updated = await apiApplication.workspaces.update({ id, userId, data });

        if (!updated) return res.status(404).json({ error: "Workspace not found" });
        return res.status(200).json(updated);
    } catch (error: any) {
        logger.error("WorkspaceController", "Update Workspace Error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function deleteWorkspaceController(req: AuthRequest, res: Response) {
    try {
        logger.info("WorkspaceController", "Deleting Workspace...");
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });

        const { id } = req.params as any;
        await apiApplication.workspaces.delete({ id, userId });

        return res.status(204).json({ success: true, message: "workspace deleted." });
    } catch (error: any) {
        logger.error("WorkspaceController", "Delete Workspace Error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}

export async function assignWorkflowToWorkspaceController(req: AuthRequest, res: Response) {
    try {
        logger.info("WorkspaceController", "Assigning Workspace...");
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Unauthorized" });

        const { workflowId, workspaceId } = req.body;

        if (!workflowId) {
            return res.status(400).json({ error: "Workflow ID is required" });
        }

        const result = await apiApplication.workflows.moveToWorkspace({
            workflowId,
            workspaceId: workspaceId || null,
            userId
        });

        return res.status(200).json({
            message: "Workflow reassigned successfully",
            result
        });
    } catch (error: any) {
        if (error instanceof Error && error.message === "Workspace not found or unauthorized") {
            return res.status(404).json({ error: "Workspace not found" });
        }
        logger.error("WorkspaceController", "Assign Workflow Error", error);
        return res.status(500).json({ error: "Internal server error" });
    }
}