import { Router } from "express";
import {
    addNodeController,
    createWorkflowController,
    deleteWorkflowController,
    duplicateWorkflowController,
    updateWorkflowMetadataController,
    executeWorkflowController,
    getWorkflowController,
    getWorkflowFullStateController,
    saveWorkflowGraphController,
} from "@/controllers/workflow.controllers";
import {
    createWorkflowTemplateController,
    listWorkflowTemplatesController,
    updateWorkflowTemplateController,
    deleteWorkflowTemplateController,
} from "@/controllers/workflow-template.controller";
import {
    createWorkspaceController,
    getWorkspacesController,
    updateWorkspaceController,
    deleteWorkspaceController,
    assignWorkflowToWorkspaceController
} from "@/controllers/workspace.controller";
import { authenticate } from "@/middleware/supabaseAuth";
import {
    deleteDeploymentController,
    deployWorkflowController,
    getAllDeploymentController,
    getDeploymentController
} from "@/controllers/deploy.workflow.controller";

const router = Router();

// Protect all workflow and template routes with the authenticated session.
router.use(authenticate);

// Core workflow lifecycle and metadata.
router.get("/", getWorkflowController as any);
router.post("/", createWorkflowController as any);
router.patch("/:workflowId", updateWorkflowMetadataController as any);
router.delete("/:workflowId", deleteWorkflowController as any);
router.post("/:workflowId/duplicate", duplicateWorkflowController as any);

// Reusable workflow templates.
router.get("/templates", listWorkflowTemplatesController as any);
router.post("/templates", createWorkflowTemplateController as any);
router.patch("/templates/:templateId", updateWorkflowTemplateController as any);
router.delete("/templates/:templateId", deleteWorkflowTemplateController as any);

// Graph and state management.
router.get("/:workflowId/graph", getWorkflowFullStateController as any);
router.post("/:workflowId/graph", saveWorkflowGraphController as any);
router.post("/:workflowId/nodes", addNodeController as any);

// Execution and deployment.
router.get("/execute/:workflowId", executeWorkflowController as any);
router.post("/deploy/:workflowId", deployWorkflowController);
router.get("/deploy/:workflowId", getDeploymentController);
router.delete("/deploy/:workflowId", deleteDeploymentController);
router.get("/deploy/all/:workflowId", getAllDeploymentController);

export default router;
