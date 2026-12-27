import { randomUUID } from "node:crypto";
import {
    createExecution,
    attachRuntimeExecutionIdentity,
    deleteDeploymentByWorkflowId, getALLDeploymentByWorkflowId,
    getDeploymentById,
    getDeploymentByWorkflowId,
    saveDeployWorkflowData, updateExecutionStatus
} from "@neuron/db";
import {supabase} from "@neuron/auth";
import {NewDeployedWorkflow} from "@neuron/db";
import {encryptSecret} from "@neuron/shared/server";
import {logger} from "@neuron/shared";
import {deployPayloadSchema} from "../schemas/deployment";
import {executeWorkflow} from "@/composition/executeWorkflow";
import {DeployedExecutionService} from "../application/index.js";
import {createWorkflowRuntimeResolver, createXironHttpAdapter} from "@repo/application/api";
import {credentialSecretReader} from "../adapters/credentialSecretReader.js";


const deploymentMetadata = (deployment: {
    id: string;
    workflowId: string;
    name: string;
    private: boolean;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
}) => ({
    id: deployment.id,
    workflowId: deployment.workflowId,
    name: deployment.name,
    private: deployment.private,
    isActive: deployment.isActive,
    createdAt: deployment.createdAt,
    updatedAt: deployment.updatedAt,
});

export const deployWorkflowController = async (req: any, res: any) => {
   try {
       logger.info("DeployWorkflowController", "[Neuron] Deploying Workflow...");
       const authHeader = req.headers.authorization;

       if (!authHeader || !authHeader.startsWith("Bearer ")) {
           return res.status(401).json({
               error: "Missing or invalid authorization token",
           });
       }

       const token = authHeader.replace("Bearer ", "");

       // 2️⃣ Validate user
       const {
           data: { user },
           error: authError,
       } = await supabase.auth.getUser(token);

       if (authError || !user) {
           return res.status(401).json({
               error: "Unauthorized",
           });
       }

       const userId = user.id;

       const { workflowId } = req.params as any;

       if (!workflowId) {
           return res.status(400).json({
               error: "Workflow ID is required",
           });
       }

        const parsed = deployPayloadSchema.safeParse(req.body);

        if (!parsed.success) {
            return res.status(400).json({
                error: "Invalid deployment payload",
            });
        }

        const { name, nodes, edges, secretKey, private: isPrivate, workflowVersionNumber, runtimeProviderId } = parsed.data;
        const deploymentId = randomUUID();
        const encryptedKey = isPrivate && secretKey
            ? process.env.SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS === "true"
                ? await credentialSecretReader.encryptDeploymentSecret(secretKey, userId, deploymentId)
                : encryptSecret(secretKey)
            : null;

        const data = {
            id: deploymentId,
            userId,
            workflowId,
            name: name ?? "Deploy",
            nodes,
            edges,
            secretKey: encryptedKey,
            private: isPrivate ?? true,
            isActive: true,
            ...(workflowVersionNumber !== undefined ? { workflowVersionNumber } : {}),
            ...(runtimeProviderId !== undefined ? { runtimeProviderId } : {})
        } satisfies NewDeployedWorkflow & { workflowVersionNumber?: number; runtimeProviderId?: string };

        logger.info("DeployWorkflowController", "[Neuron] Deployment validated", {
            workflowId,
            nodeCount: nodes.length,
            edgeCount: edges.length,
        });

       const deployment = await saveDeployWorkflowData(workflowId, data);

       return res.status(200).json(deploymentMetadata(deployment));
   }catch (e: any) {

       if (e instanceof Error && e.name === "DeploymentOwnershipError") {
           return res.status(404).json({
               error: "Workflow not found or unauthorized",
           });
       }
       if (e instanceof Error && e.name === "DeploymentRuntimePinError") {
           return res.status(409).json({
               error: "Deployment version is not ready",
               message: e.message,
           });
       }

       logger.error("DeployWorkflowController", "Deployment request failed", e);
       return res.status(500).json({
           error: "Internal server error",
       });
   }
}


export const getDeploymentController = async (req: any, res: any) => {
    try {
        logger.info("DeployWorkflowController", "[Neuron] Deployments...");
        const { workflowId } = req.params as any;

        if (!workflowId) {
            return res.status(400).json({
                error: "Workflow ID is required",
            });
        }

        const userId = req.user.id;
        const deployment = await getDeploymentByWorkflowId(workflowId, userId);

        logger.debug("DeployWorkflowController", "Fetched deployed workflow", {
            workflowId,
            deploymentId: deployment?.id,
        });

        if (!deployment) {
            return res.status(404).json({
                success: false,
                message: "No active deployment found for this workflow."
            });
        }

        return res.status(200).json({
            id: deployment.id,
            name: deployment.name,
            private: deployment.private,
            isActive: deployment.isActive,
            createdAt: deployment.createdAt,
            updatedAt: deployment.updatedAt,
        });
    }catch (e: any) {

        logger.error("DeployWorkflowController", "Failed to fetch deployment", e);
        return res.status(500).json({
            error: "Internal server error",
        });
    }
}

export const getAllDeploymentController = async (req: any, res: any) => {
    try {
        logger.info("DeployWorkflowController", "[Neuron] Deployments...");
        const { workflowId } = req.params as any;

        if (!workflowId) {
            return res.status(400).json({
                error: "Workflow ID is required",
            });
        }

        const userId = req.user.id;
        const deployment = await getALLDeploymentByWorkflowId(workflowId, userId);

        logger.debug("DeployWorkflowController", "Fetched all deployed workflows", {
            workflowId,
            count: deployment?.length ?? 0,
        });

        return res.status(200).json((deployment ?? []).map(deploymentMetadata));

    }catch (e: any) {

        logger.error("DeployWorkflowController", "Failed to fetch deployments", e);
        return res.status(500).json({
            error: "Internal server error",
        });
    }
}


export const deleteDeploymentController = async (req: any, res: any) => {
    const { workflowId } = req.params;

    try {
        const userId = req.user.id;
        // We call your existing service function
        const deleted = await deleteDeploymentByWorkflowId(workflowId, userId);

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: "No active deployment found for this workflow."
            });
        }

        return res.status(200).json({
            success: true,
            message: "Orchestration terminated successfully.",
            data: deploymentMetadata(deleted)
        });
    } catch (error) {
        logger.error("DeployWorkflowController", "[Neuron Delete Error]", error);
        return res.status(500).json({
            success: false,
            message: "Internal Kernel Error while dismantling deployment."
        });
    }
};


export const executeDeployedWorkflowController = async (req: any, res: any) => {
    const { deploymentId } = req.params as any;

    try {
        // The engine wrapper is the single orchestration entry; collaborators
        // are composed there per deployment owner/workflow at execution time.
        const service = new DeployedExecutionService({
            executeWorkflow,
            getDeploymentById,
            createExecution,
            updateExecutionStatus,
            attachRuntimeExecutionIdentity,
            runtimeResolver: createWorkflowRuntimeResolver(
                process.env.WORKFLOW_RUNTIME_PROVIDER_ID === "xiron" &&
                process.env.XIRON_RUNTIME_BASE_URL &&
                process.env.XIRON_RUNTIME_TOKEN
                    ? [createXironHttpAdapter({
                        baseUrl: process.env.XIRON_RUNTIME_BASE_URL,
                        token: process.env.XIRON_RUNTIME_TOKEN,
                    })]
                    : []
            ),
            decryptDeploymentSecret: (value, userId, id) =>
                credentialSecretReader.decryptDeploymentSecret(value, userId, id)
        });

        return await service.execute(req, res, deploymentId);
    } catch (error) {
        logger.error("DeployWorkflowController", "[Neuron Kernel Error]", error);
        return res.status(500).json({
            success: false,
            error: "Internal Orchestration Failure",
            message: "The execution engine encountered a fatal hydration error."
        });
    }
};
