import { createWorkflowTemplateController, listWorkflowTemplatesController } from "@/controllers/workflow-template.controller";\nimport {\n    createWorkflowTemplateController, listWorkflowTemplatesController,\n     Router } from "express";
import {
    addNodeController,
    createWorkflowController, deleteWorkflowController, updateWorkflowMetadataController,
    executeWorkflowController,
    getWorkflowController,
    getWorkflowFullStateController,
    saveWorkflowGraphController,
} from "@/controllers/workflow.controllers";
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
    deployWorkflowController, getAllDeploymentController,
    getDeploymentController
} from "@/controllers/deploy.workflow.controller";

const router = Router();

// --- Global Middleware ---
// Protects all routes defined below this line
router.use(authenticate);

// --- Core Workflows ---
router.get("/", getWorkflowController as any);
router.post("/", createWorkflowController as any);
router.delete("/:workflowId", deleteWorkflowController as any);
router.patch("/:workflowId", updateWorkflowMetadataController as any);

// --- Graph & State Management ---
router.get("/:workflowId/graph", getWorkflowFullStateController as any);
router.post("/:workflowId/graph", saveWorkflowGraphController as any);
router.post("/:workflowId/nodes", addNodeController as any);

// --- Workflow templates ---
router.get("/templates", listWorkflowTemplatesController as any);
router.post("/templates", createWorkflowTemplateController as any);

// --- Execution & Deployment ---
router.get("/execute/:workflowId", executeWorkflowController as any);
router.post("/deploy/:workflowId", deployWorkflowController);
router.get("/deploy/:workflowId", getDeploymentController);
router.delete("/deploy/:workflowId", deleteDeploymentController);
router.get("/deploy/all/:workflowId", getAllDeploymentController);


export default router;