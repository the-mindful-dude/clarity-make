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
import type {WorkflowRuntimeResolver, RuntimeArtifactReference} from "@repo/application/api";
import {reconcileRuntimeExecution} from "./runtime-execution-reconciliation.service.js";
import {startRuntimeExecutionWithRetry} from "./runtime-execution-start.service.js";

export interface DeploymentRecord {
    id: string;
    workflowId: string;
    workflowVersionId: string | null;
    runtimeArtifactId: string | null;
    runtimeArtifact?: RuntimeArtifactReference | null;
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
    createExecution: (input: {workflowId: string; userId: string; workflowVersionId?: string}) => Promise<ExecutionRecord | null | undefined>;
    runtimeResolver?: WorkflowRuntimeResolver;
    attachRuntimeExecutionIdentity?: (input: {
        executionId: string; userId: string; workflowId: string; providerId: string;
        instanceId: string; runtimeExecutionId: string; providerStatus: string;
    }) => Promise<unknown>;
    updateExecutionStatus: (
        params: {executionId: string; userId: string; status: "running" | "success" | "failed" | "timeout" | "cancelled"; result?: any; finishedAt?: Date; runtimeProviderStatus?: string},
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


    private async executePinnedRuntime(res: Response, deployment: DeploymentRecord, executionId: string) {
        const failExecution = async (message: string, status = 502) => {
            try {
                await this.deps.updateExecutionStatus({
                    executionId, userId: deployment.userId, status: "failed", result: { message },
                }, deployment.workflowId);
            } catch (persistenceError) {
                logger.error("DeployedExecution", "Failed to persist pinned runtime launch failure", persistenceError);
            }
            return res.status(status).json({
                success: false,
                error: "Runtime Execution Unavailable",
                message,
                executionId,
            });
        };

        if (!deployment.workflowVersionId || !deployment.runtimeArtifactId || !deployment.runtimeArtifact) {
            return failExecution("The deployment has an incomplete immutable runtime artifact reference.", 409);
        }
        if (!this.deps.runtimeResolver || !this.deps.attachRuntimeExecutionIdentity) {
            return failExecution("The pinned runtime provider is not configured for deployed execution.", 503);
        }
        const reference = deployment.runtimeArtifact;
        if (typeof reference.provider !== "string" || !reference.provider.trim() ||
            typeof reference.artifactId !== "string" || !reference.artifactId.trim() ||
            typeof reference.revision !== "string" || !reference.revision.trim()) {
            return failExecution("The pinned runtime artifact reference is malformed.", 409);
        }
        const resolved = this.deps.runtimeResolver.resolve(reference.provider);
        if (!resolved.ok) return failExecution(resolved.error.message, 503);
        const runtime = resolved.value;
        if (runtime.providerId !== reference.provider ||
            !runtime.capabilities.instanceProvisioning || !runtime.capabilities.detachedExecution) {
            return failExecution("The pinned runtime provider cannot provision and start detached executions.", 503);
        }

        // A lost start response is ambiguous: the provider may already be running the work.
        // Do not launch unless the provider contract guarantees replay-safe start requests.
        if (runtime.capabilities.idempotentExecutionStart !== true) {
            return failExecution("The pinned runtime provider does not guarantee idempotent execution startup; launch is disabled until that guarantee is verified.", 503);
        }

        let provisioned;
        try {
            provisioned = await runtime.provision(reference);
        } catch (error) {
            return failExecution(error instanceof Error ? error.message : "The runtime provider failed while provisioning an execution instance.");
        }
        if (!provisioned.ok) return failExecution(provisioned.error.message);
        if (provisioned.value.provider !== reference.provider ||
            provisioned.value.artifact.artifactId !== reference.artifactId ||
            provisioned.value.artifact.revision !== reference.revision ||
            (reference.digest !== undefined && provisioned.value.artifact.digest !== reference.digest)) {
            return failExecution("The runtime provisioned an instance for a different artifact identity or digest.", 502);
        }

        let started;
        try {
            started = await startRuntimeExecutionWithRetry(() => runtime.start(provisioned.value.id, {
                waitForCompletion: false,
                idempotencyKey: executionId,
                correlationId: executionId,
                metadata: { deploymentId: deployment.id, workflowVersionId: deployment.workflowVersionId },
            }));
        } catch (error) {
            return failExecution(error instanceof Error ? error.message : "The runtime provider failed while starting the execution.");
        }
        if (!started.ok) return failExecution(started.error.message);
        if (typeof started.value.id !== "string" || !started.value.id.trim() ||
            typeof started.value.providerStatus !== "string" || !started.value.providerStatus.trim()) {
            return failExecution("The runtime returned an incomplete execution identity.", 502);
        }
        if (started.value.instanceId !== provisioned.value.id) {
            return failExecution("The runtime execution references a different instance.", 502);
        }

        const compensateStartedExecution = async (reason: string): Promise<boolean> => {
            if (!runtime.capabilities.cancellation) return false;
            try {
                const cancelled = await runtime.cancel(provisioned.value.id, started.value.id, reason);
                if (!cancelled.ok) {
                    logger.error("DeployedExecution", "Provider compensation was rejected; external execution may remain active", {
                        providerId: runtime.providerId, executionId, instanceId: provisioned.value.id,
                        runtimeExecutionId: started.value.id, error: cancelled.error,
                    });
                    return false;
                }
                if (cancelled.value.id !== started.value.id ||
                    cancelled.value.instanceId !== provisioned.value.id ||
                    cancelled.value.status !== "cancelled") {
                    logger.error("DeployedExecution", "Provider compensation did not confirm cancellation of the requested execution", {
                        providerId: runtime.providerId, executionId, instanceId: provisioned.value.id,
                        runtimeExecutionId: started.value.id,
                        returnedExecutionId: cancelled.value.id,
                        returnedInstanceId: cancelled.value.instanceId,
                        returnedStatus: cancelled.value.status,
                    });
                    return false;
                }
                return true;
            } catch (cancelError) {
                logger.error("DeployedExecution", "Provider compensation threw; external execution may remain active", {
                    providerId: runtime.providerId, executionId, instanceId: provisioned.value.id,
                    runtimeExecutionId: started.value.id, error: cancelError,
                });
                return false;
            }
        };

        try {
            const attached = await this.deps.attachRuntimeExecutionIdentity({
                executionId,
                userId: deployment.userId,
                workflowId: deployment.workflowId,
                providerId: runtime.providerId,
                instanceId: provisioned.value.id,
                runtimeExecutionId: started.value.id,
                providerStatus: started.value.providerStatus,
            }) as { status?: string } | null;
            // Cancellation may win locally after provider.start() but before
            // identity attachment. Once the identity is durable, compensate by
            // cancelling the now-addressable provider execution.
            if (attached?.status === "cancelled" && runtime.capabilities.cancellation) {
                try {
                    const cancelled = await runtime.cancel(
                        provisioned.value.id,
                        started.value.id,
                        "Clarity execution was cancelled while provider startup was in flight",
                    );
                    if (!cancelled.ok || cancelled.value.id !== started.value.id ||
                        cancelled.value.instanceId !== provisioned.value.id || cancelled.value.status !== "cancelled") {
                        logger.error("DeployedExecution", "Provider cancellation was not confirmed after startup/cancellation race", {
                            providerId: runtime.providerId, executionId, instanceId: provisioned.value.id,
                            runtimeExecutionId: started.value.id,
                            error: cancelled.ok ? undefined : cancelled.error,
                            returnedStatus: cancelled.ok ? cancelled.value.status : undefined,
                        });
                        return res.status(502).json({
                            success: false, error: "Runtime Cleanup Required",
                            message: "The Clarity execution was cancelled, but the provider has not confirmed cancellation of its external execution.",
                            executionId, provider: runtime.providerId, instanceId: provisioned.value.id,
                            runtimeExecutionId: started.value.id,
                        });
                    }
                } catch (cancelError) {
                    logger.error("DeployedExecution", "Provider cancellation threw after startup/cancellation race", {
                        providerId: runtime.providerId, executionId, instanceId: provisioned.value.id,
                        runtimeExecutionId: started.value.id, error: cancelError,
                    });
                    return res.status(502).json({
                        success: false, error: "Runtime Cleanup Required",
                        message: "The Clarity execution was cancelled, but the provider cancellation request failed.",
                        executionId, provider: runtime.providerId, instanceId: provisioned.value.id,
                        runtimeExecutionId: started.value.id,
                    });
                }
                return res.status(409).json({
                    success: false, error: "Execution Cancelled",
                    executionId, runtimeExecutionId: started.value.id, status: "cancelled",
                });
            }
        } catch (error) {
            const compensated = await compensateStartedExecution("Clarity could not persist runtime execution identity");
            if (!compensated) {
                // Identity persistence failed, so reconciliation cannot address this
                // provider execution. Preserve the non-terminal record and expose the
                // exact provider identity for operator recovery.
                return res.status(502).json({
                    success: false, error: "Runtime Cleanup Required",
                    message: error instanceof Error ? error.message : "Could not persist runtime execution identity; provider cancellation was not confirmed.",
                    executionId, provider: runtime.providerId, instanceId: provisioned.value.id,
                    runtimeExecutionId: started.value.id,
                });
            }
            return failExecution(error instanceof Error ? error.message : "Could not persist runtime execution identity.");
        }

        const terminal = started.value.status === "succeeded" || started.value.status === "failed" ||
            started.value.status === "cancelled" || started.value.status === "timed_out";
        if (terminal) {
            const reconciled = await reconcileRuntimeExecution({
                id: executionId,
                workflowId: deployment.workflowId,
                userId: deployment.userId,
                status: "running",
                runtimeProviderId: runtime.providerId,
                runtimeInstanceId: provisioned.value.id,
                runtimeExecutionId: started.value.id,
            }, {
                runtimeResolver: this.deps.runtimeResolver,
                updateExecutionStatus: (params, workflowId) => this.deps.updateExecutionStatus(params, workflowId),
            });
            if (!reconciled.ok) {
                // Keep the execution eligible for the durable reconciliation worker.
                // Never convert an unverified provider result into a terminal record.
                return res.status(502).json({
                    success: false,
                    error: "Runtime Outcome Pending Reconciliation",
                    code: reconciled.error.code,
                    message: reconciled.error.message,
                    executionId,
                    runtimeExecutionId: started.value.id,
                });
            }
            const {status, result} = reconciled.value;
            return res.status(status === "success" ? 200 : 502).json({
                success: status === "success",
                executionId,
                runtimeExecutionId: started.value.id,
                status,
                result,
            });
        }

        try {
            await this.deps.updateExecutionStatus({
                executionId,
                userId: deployment.userId,
                status: "running",
                result: { provider: runtime.providerId, runtimeExecutionId: started.value.id },
            }, deployment.workflowId);
        } catch (error) {
            const compensated = await compensateStartedExecution("Clarity could not persist running status");
            if (!compensated) {
                // The provider identity is durable; keep the local record eligible
                // for the existing reconciliation worker rather than terminalizing it.
                return res.status(502).json({
                    success: false, error: "Runtime Outcome Pending Reconciliation",
                    message: error instanceof Error ? error.message : "Could not persist runtime execution status; provider cancellation was not confirmed.",
                    executionId, runtimeExecutionId: started.value.id,
                });
            }
            return failExecution(error instanceof Error ? error.message : "Could not persist runtime execution status.");
        }
        return res.status(202).json({
            success: true,
            message: "Execution accepted by the configured workflow runtime.",
            executionId,
            runtime: {
                provider: runtime.providerId,
                instanceId: provisioned.value.id,
                executionId: started.value.id,
                status: started.value.status,
                providerStatus: started.value.providerStatus,
            },
        });
    }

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
            ...(deployment.workflowVersionId ? { workflowVersionId: deployment.workflowVersionId } : {}),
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

        if (deployment.runtimeArtifactId != null || deployment.workflowVersionId != null) {
            return this.executePinnedRuntime(res, deployment, execution.id);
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
