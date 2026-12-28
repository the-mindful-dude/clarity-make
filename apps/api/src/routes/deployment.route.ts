import {Router} from "express";
import rateLimit from "express-rate-limit";
import {executeDeployedWorkflowController} from "@/controllers/deploy.workflow.controller";
import {perDeploymentExecutionRateLimit} from "@/schemas/api-hardening";

const router = Router();

const perDeploymentLimiter = rateLimit(perDeploymentExecutionRateLimit);

// The per-IP quota is mounted in index.ts; this is the per-deployment dimension.
// The frozen route path, handler, and success body are unchanged.
router.get("/:deploymentId", perDeploymentLimiter, executeDeployedWorkflowController);

export default router;