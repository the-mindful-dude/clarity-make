import {timingSafeEqual} from "node:crypto";
import type {Response} from "express";
import {logger} from "@neuron/shared";
import {
    buildPublicExecutionAuditEvent,
    createPrivateAuthLockout,
    getClientIp,
    type PrivateAuthLockout,
    type PublicExecutionAuditEvent,
} from "../schemas/api-hardening.js";
import {HttpExecutionProjector} from "./projectors/http-execution.projector.js";
import type {ExecuteWorkflowCommand, WorkflowExecutionResult} from "./execute-workflow.use-case.js";
import {deploymentGraphSchema} from "../schemas/deployment.js";

export interface DeploymentRecord {
    id: string;
    workflowId: string;
    workflowVersionId: string | null;
    runtimeArtifactId: string | null;
    userId: string;
    private: boolean;
    secretKey: string | null;
    /** Untrusted JSONB values; validated before execution. */
    nodes: unknown;
    edges: unknown;
}

export interface ExecutionRecord {
    id: string;
}

export type ExecuteWorkflowFn = (command: ExecuteWorkflowCommand) => Promise<WorkflowExecutionResult>;

export interface DeployedExecutionDeps {
    executeWorkflow: ExecuteWorkflowFn;
    getDeploymentById: (id: string) => Promise<DeploymentRecord | null | undefined>;
    createExecution: (input: {workflowId: string; userId: string}) => Promise<ExecutionRecord | null | undefined>;
    updateExecutionStatus: (
        params: {executionId: string; userId: string; status: "running" | "success" | "failed" | "timeout" | "cancelled"; result?: any},
        workflowId?: string
    ) => Promise<any>;
    /** Test seams; production uses the module-level defaults below. */
    auditPublicExecution?: (event: PublicExecutionAuditEvent) => void;
    privateAuthLockout?: PrivateAuthLockout;
    decryptDeploymentSecret: (value: string, userId: string, deploymentId: string) => Promise<string>;
}

const defaultAuditPublicExecution = (event: PublicExecutionAuditEvent): void => {
    logger.info("PublicExecution", "Public deployment execution", {...event});
};

const defaultPrivateAuthLockout = createPrivateAuthLockout();

export class DeployedExecutionService {
    constructor(private readonly deps: DeployedExecutionDeps) {}

    async execute(req: any, res: Response, deploymentId: string) {
        const deployment = await this.deps.getDeploymentById(deploymentId);

        if (!deployment) {
            return res.status(404).json({
                success: false,
                error: "Target Not Found",
                message: "No active workflow matches the provided ID."
            });
        }

        // Only an explicit `private: false` is public. Missing/null/legacy
        // values fail closed onto the key-authenticated path (D-11/D-19).
        const isPublic = deployment.private === false;
        const clientIp = getClientIp(req);
        const lockout = this.deps.privateAuthLockout ?? defaultPrivateAuthLockout;
        const lockKey = `${deploymentId}:${clientIp}`;

        // Both public and private executions require a complete persisted
        // execution identity and graph. Public visibility bypasses key auth,
        // never ownership or execution-integrity requirements.
        const graphResult = deploymentGraphSchema.safeParse({
            nodes: deployment.nodes,
            edges: deployment.edges,
        });

        if (
            typeof deployment.id !== "string" ||
            typeof deployment.userId !== "string" ||
            typeof deployment.workflowId !== "string" ||
            !graphResult.success
        ) {
            if (!isPublic) lockout.recordFailure(lockKey);
            return res.status(403).json({
                success: false,
                error: "Invalid Deployment",
                message: "The deployment identity or workflow graph is unavailable or invalid."
            });
        }

        if (!isPublic) {
            // Persisted credentials can be incomplete during migrations or
            // manual repair. Reject them before invoking the row-bound reader.
            if (typeof deployment.secretKey !== "string") {
                lockout.recordFailure(lockKey);
                return res.status(403).json({
                    success: false,
                    error: "Invalid Identity",
                    message: "The deployment credential is unavailable or invalid."
                });
            }

            if (lockout.isLocked(lockKey)) {
                return res.status(429).json({
                    success: false,
                    error: "Too Many Requests",
                    message: "Too many failed authentication attempts. Please wait a moment."
                });
            }

            const providedKey = req.headers['x-neuron-key'];

            if (!providedKey || typeof providedKey !== 'string') {
                lockout.recordFailure(lockKey);
                return res.status(401).json({
                    success: false,
                    error: "Authentication Required",
                    message: "Missing 'X-Neuron-Key' header."
                });
            }

            try {
                const decryptedMaster = await this.deps.decryptDeploymentSecret(
                    deployment.secretKey,
                    deployment.userId,
                    deployment.id
                );
                const isMatch = timingSafeEqual(
                    Buffer.from(providedKey),
                    Buffer.from(decryptedMaster)
                );
                if (!isMatch) throw new Error("Mismatch");
            } catch {
                lockout.recordFailure(lockKey);
                return res.status(403).json({
                    success: false,
                    error: "Invalid Identity",
                    message: "The provided secret key is incorrect or tampered with."
                });
            }

            lockout.clear(lockKey);
        }

        const execution = await this.deps.createExecution({
            workflowId: deployment.workflowId,
            userId: deployment.userId,
        });

        if (!execution) throw new Error("Failed to initialize execution record");

        if (isPublic) {
            (this.deps.auditPublicExecution ?? defaultAuditPublicExecution)(
                buildPublicExecutionAuditEvent({
                    deploymentId,
                    workflowId: deployment.workflowId,
                    executionId: execution.id,
                    clientIp,
                })
            );
        }

        const command: ExecuteWorkflowCommand = {
            executionId: execution.id,
            workflowId: deployment.workflowId,
            graph: {
                nodes: graphResult.data.nodes as any[],
                edges: graphResult.data.edges as any[],
            },
            userId: deployment.userId,
            request: req
        };

        try {
            await this.deps.updateExecutionStatus({
                executionId: execution.id,
                status: "running",
                userId: deployment.userId,
            }, deployment.workflowId);
            const finalContext = await this.deps.executeWorkflow(command);

            await this.deps.updateExecutionStatus({
                executionId: execution.id,
                status: "success",
                userId: deployment.userId,
                result: finalContext.response?.body ?? "Executed",
            }, deployment.workflowId);

            return HttpExecutionProjector.projectDeployedSuccess(res, finalContext);
        } catch (execError: any) {
            await this.deps.updateExecutionStatus({
                executionId: execution.id,
                status: "failed",
                userId: deployment.userId,
                result: execError.message,
            }, deployment.workflowId);

            return HttpExecutionProjector.projectDeployedExecutionError(res, execError);
        }
    }
}
