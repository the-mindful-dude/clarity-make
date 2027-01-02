import { describe, expect, it, vi } from "vitest";
import { DeployedExecutionService } from "../src/application/deployed-execution.service.js";
import { success } from "@repo/application/api";
import type { WorkflowRuntimePort, WorkflowRuntimeResolver } from "@repo/application/api";

function response() {
    return {
        statusCode: 200,
        body: undefined as unknown,
        status(code: number) { this.statusCode = code; return this; },
        json(body: unknown) { this.body = body; return this; },
    };
}

function runtime(overrides: Partial<WorkflowRuntimePort> = {}) {
    const provider: WorkflowRuntimePort = {
        providerId: "xiron",
        capabilities: {
            artifactRegistration: true,
            instanceProvisioning: true,
            detachedExecution: true,
            executionInspection: true,
            resultRetrieval: true,
            cancellation: true,
            signals: true,
            eventStreaming: false,
            idempotentExecutionStart: true,
        },
        registerArtifact: vi.fn(),
        provision: vi.fn(async (artifact) => success({
            id: "instance-1", provider: "xiron", artifact, status: "ready" as const,
        })),
        start: vi.fn(async () => success({
            id: "runtime-execution-1", instanceId: "instance-1", status: "running" as const,
            providerStatus: "running",
        })),
        inspect: vi.fn(),
        retrieveResult: vi.fn(),
        cancel: vi.fn(async () => success({
            id: "runtime-execution-1", instanceId: "instance-1", status: "cancelled" as const,
            providerStatus: "cancelled",
        })),
        publishSignal: vi.fn(),
        ...overrides,
    };
    const resolver: WorkflowRuntimeResolver = {
        resolve: vi.fn(() => success(provider)),
        list: () => ["xiron"],
    };
    return { provider, resolver };
}

function deps(runtimeResolver?: WorkflowRuntimeResolver) {
    return {
        executeWorkflow: vi.fn(async () => ({ nodesContext: {}, response: undefined })),
        getDeploymentById: vi.fn(async () => ({
            id: "deployment-1",
            workflowId: "workflow-1",
            workflowVersionId: "version-1",
            runtimeArtifactId: "mapping-1",
            runtimeArtifact: {
                provider: "xiron", artifactId: "assembly-7", revision: "7",
                digest: "sha256:abc",
            },
            userId: "user-1",
            private: false,
            secretKey: null,
            nodes: [{ id: "node-1", type: "task", config: {} }],
            edges: [],
        })),
        createExecution: vi.fn(async () => ({ id: "execution-1" })),
        updateExecutionStatus: vi.fn(async () => ({})),
        attachRuntimeExecutionIdentity: vi.fn(async () => ({})),
        decryptDeploymentSecret: vi.fn(async (value: string) => value),
        ...(runtimeResolver ? { runtimeResolver } : {}),
    };
}

describe("pinned deployment runtime execution", () => {
    it("provisions the already-registered artifact and starts a detached execution", async () => {
        const { provider, resolver } = runtime();
        const dependencies = deps(resolver);
        const res = response();
        const service = new DeployedExecutionService(dependencies as any);

        await service.execute({ headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1");

        expect(provider.registerArtifact).not.toHaveBeenCalled();
        expect(provider.provision).toHaveBeenCalledWith({
            provider: "xiron", artifactId: "assembly-7", revision: "7", digest: "sha256:abc",
        });
        expect(provider.start).toHaveBeenCalledWith("instance-1", expect.objectContaining({
            waitForCompletion: false,
            idempotencyKey: "execution-1",
            correlationId: "execution-1",
            metadata: { deploymentId: "deployment-1", workflowVersionId: "version-1" },
        }));
        expect(dependencies.createExecution).toHaveBeenCalledWith({
            workflowId: "workflow-1", userId: "user-1", workflowVersionId: "version-1",
        });
        expect(dependencies.attachRuntimeExecutionIdentity).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-1",
            providerId: "xiron",
            instanceId: "instance-1",
            runtimeExecutionId: "runtime-execution-1",
        }));
        expect(dependencies.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-1", status: "running",
        }), "workflow-1");
        expect(dependencies.executeWorkflow).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(202);
        expect(res.body).toMatchObject({
            success: true,
            executionId: "execution-1",
            runtime: { provider: "xiron", executionId: "runtime-execution-1", status: "running" },
        });
    });


    it("rejects a provisioned artifact whose provider digest differs from the deployment pin", async () => {
        const { provider, resolver } = runtime({
            provision: vi.fn(async (artifact) => success({
                id: "instance-1",
                provider: "xiron",
                artifact: { ...artifact, digest: "sha256:different" },
                status: "ready" as const,
            })),
        });
        const dependencies = deps(resolver);
        const res = response();

        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );

        expect(provider.start).not.toHaveBeenCalled();
        expect(dependencies.attachRuntimeExecutionIdentity).not.toHaveBeenCalled();
        expect(dependencies.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-1",
            status: "failed",
            result: { message: "The runtime provisioned an instance for a different artifact identity or digest." },
        }), "workflow-1");
        expect(res.statusCode).toBe(502);
    });

    it("fails closed before provisioning when the provider cannot guarantee idempotent startup", async () => {
        const { provider, resolver } = runtime({
            capabilities: {
                artifactRegistration: true, instanceProvisioning: true, detachedExecution: true,
                executionInspection: true, resultRetrieval: true, cancellation: true, signals: true,
                eventStreaming: false, idempotentExecutionStart: false,
            },
        });
        const dependencies = deps(resolver);
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(provider.provision).not.toHaveBeenCalled();
        expect(provider.start).not.toHaveBeenCalled();
        expect(dependencies.attachRuntimeExecutionIdentity).not.toHaveBeenCalled();
        expect(dependencies.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-1", status: "failed",
        }), "workflow-1");
        expect(res.statusCode).toBe(503);
        expect(res.body).toMatchObject({ success: false, executionId: "execution-1" });
    });
    it("replays a transiently ambiguous start with the same idempotency key", async () => {
        const start = vi.fn()
            .mockResolvedValueOnce({
                ok: false as const,
                error: { code: "RUNTIME_REQUEST_TIMEOUT", message: "response timed out", retryable: true },
            })
            .mockResolvedValueOnce(success({
                id: "runtime-execution-1", instanceId: "instance-1",
                status: "running" as const, providerStatus: "running",
            }));
        const { provider, resolver } = runtime({ start });
        const dependencies = deps(resolver);
        const res = response();

        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );

        expect(start).toHaveBeenCalledTimes(2);
        expect(start.mock.calls[0]?.[1]).toEqual(start.mock.calls[1]?.[1]);
        expect(start.mock.calls[0]?.[1]).toMatchObject({ idempotencyKey: "execution-1" });
        expect(dependencies.attachRuntimeExecutionIdentity).toHaveBeenCalledOnce();
        expect(res.statusCode).toBe(202);
        expect(provider.cancel).not.toHaveBeenCalled();
    });

    it("does not retry a non-retryable provider start rejection", async () => {
        const start = vi.fn(async () => ({
            ok: false as const,
            error: { code: "RUNTIME_ARTIFACT_INVALID", message: "invalid input", retryable: false },
        }));
        const { resolver } = runtime({ start });
        const dependencies = deps(resolver);
        const res = response();

        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );

        expect(start).toHaveBeenCalledOnce();
        expect(dependencies.attachRuntimeExecutionIdentity).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(502);
    });

    it("persists a failed execution when provider provisioning throws", async () => {
        const { resolver } = runtime({
            provision: vi.fn(async () => { throw new Error("provider provisioning crashed"); }),
        });
        const dependencies = deps(resolver);
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(dependencies.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-1", status: "failed", result: { message: "provider provisioning crashed" },
        }), "workflow-1");
        expect(res.statusCode).toBe(502);
        expect(dependencies.attachRuntimeExecutionIdentity).not.toHaveBeenCalled();
    });

    it("persists a failed execution when provider startup throws before returning an identity", async () => {
        const { provider, resolver } = runtime({
            start: vi.fn(async () => { throw new Error("provider startup crashed"); }),
        });
        const dependencies = deps(resolver);
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(dependencies.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            executionId: "execution-1", status: "failed", result: { message: "provider startup crashed" },
        }), "workflow-1");
        expect(provider.cancel).not.toHaveBeenCalled();
        expect(dependencies.attachRuntimeExecutionIdentity).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(502);
    });

    it("rejects provider responses that omit execution identity fields", async () => {
        const { resolver } = runtime({
            start: vi.fn(async () => success({
                id: " ", instanceId: "instance-1", status: "running" as const, providerStatus: "running",
            })),
        });
        const dependencies = deps(resolver);
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(dependencies.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }), "workflow-1");
        expect(dependencies.attachRuntimeExecutionIdentity).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(502);
    });

    it("compensates provider startup when local cancellation wins before identity attachment", async () => {
        const { provider, resolver } = runtime();
        const dependencies = deps(resolver);
        dependencies.attachRuntimeExecutionIdentity.mockResolvedValue({ status: "cancelled" });
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(provider.cancel).toHaveBeenCalledWith(
            "instance-1", "runtime-execution-1",
            "Clarity execution was cancelled while provider startup was in flight",
        );
        expect(dependencies.updateExecutionStatus).not.toHaveBeenCalledWith(
            expect.objectContaining({ status: "running" }), "workflow-1",
        );
        expect(res.statusCode).toBe(409);
        expect(res.body).toMatchObject({ status: "cancelled", executionId: "execution-1" });
    });

    it("returns cleanup required when provider cancellation throws during the startup race", async () => {
        const { provider, resolver } = runtime({
            cancel: vi.fn(async () => { throw new Error("provider unavailable"); }),
        });
        const dependencies = deps(resolver);
        dependencies.attachRuntimeExecutionIdentity.mockResolvedValue({ status: "cancelled" });
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(provider.cancel).toHaveBeenCalledOnce();
        expect(res.statusCode).toBe(502);
        expect(res.body).toMatchObject({ error: "Runtime Cleanup Required", runtimeExecutionId: "runtime-execution-1" });
    });

    it("persists an immediately completed provider execution without invoking the legacy executor", async () => {
        const { provider, resolver } = runtime({
            start: vi.fn(async () => success({
                id: "runtime-execution-1",
                instanceId: "instance-1",
                status: "succeeded" as const,
                providerStatus: "succeeded",
            })),
            inspect: vi.fn(async () => success({
                id: "runtime-execution-1",
                instanceId: "instance-1",
                status: "succeeded" as const,
                providerStatus: "succeeded",
            })),
            retrieveResult: vi.fn(async () => success({
                executionId: "runtime-execution-1",
                instanceId: "instance-1",
                status: "succeeded" as const,
                output: { completed: true },
            })),
        });
        const dependencies = deps(resolver);
        const res = response();

        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );

        expect(dependencies.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            status: "success",
            result: { completed: true },
            runtimeProviderStatus: "succeeded",
        }), "workflow-1");
        expect(res.statusCode).toBe(200);
        expect(res.body).toMatchObject({
            success: true,
            status: "success",
            result: { completed: true },
        });
        expect(provider.registerArtifact).not.toHaveBeenCalled();
        expect(dependencies.executeWorkflow).not.toHaveBeenCalled();
    });

    it("does not persist a terminal outcome when immediate result retrieval fails", async () => {
        const { provider, resolver } = runtime({
            start: vi.fn(async () => success({
                id: "runtime-execution-1", instanceId: "instance-1",
                status: "succeeded" as const, providerStatus: "succeeded",
            })),
            inspect: vi.fn(async () => success({
                id: "runtime-execution-1", instanceId: "instance-1",
                status: "succeeded" as const, providerStatus: "succeeded",
            })),
            retrieveResult: vi.fn(async () => ({
                ok: false as const,
                error: { code: "RUNTIME_RESULT_UNAVAILABLE", message: "temporarily unavailable", retryable: true },
            })),
        });
        const dependencies = deps(resolver);
        const res = response();

        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );

        expect(provider.retrieveResult).toHaveBeenCalledOnce();
        expect(dependencies.updateExecutionStatus).not.toHaveBeenCalledWith(
            expect.objectContaining({ status: "success" }), "workflow-1",
        );
        expect(res.statusCode).toBe(502);
        expect(res.body).toMatchObject({
            success: false,
            error: "Runtime Outcome Pending Reconciliation",
            code: "RUNTIME_RESULT_UNAVAILABLE",
        });
    });

    it("preserves explicit null output for immediately completed provider executions", async () => {
        const { resolver } = runtime({
            start: vi.fn(async () => success({
                id: "runtime-execution-1", instanceId: "instance-1",
                status: "succeeded" as const, providerStatus: "succeeded",
            })),
            inspect: vi.fn(async () => success({
                id: "runtime-execution-1", instanceId: "instance-1",
                status: "succeeded" as const, providerStatus: "succeeded",
            })),
            retrieveResult: vi.fn(async () => success({
                executionId: "runtime-execution-1", instanceId: "instance-1",
                status: "succeeded" as const, output: null,
            })),
        });
        const dependencies = deps(resolver);
        const res = response();

        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );

        expect(dependencies.updateExecutionStatus).toHaveBeenCalledWith(expect.objectContaining({
            status: "success", result: null,
        }), "workflow-1");
        expect(res.body).toMatchObject({ success: true, status: "success", result: null });
    });

    it("fails closed for pinned deployments when no runtime provider is configured", async () => {
        const dependencies = deps();
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(res.statusCode).toBe(503);
        expect(dependencies.executeWorkflow).not.toHaveBeenCalled();
        expect(dependencies.updateExecutionStatus).toHaveBeenCalledWith(
            expect.objectContaining({ status: "failed" }), "workflow-1",
        );
    });

    it("cancels the provider execution if Clarity cannot persist its runtime identity", async () => {
        const { provider, resolver } = runtime();
        const dependencies = deps(resolver);
        dependencies.attachRuntimeExecutionIdentity.mockRejectedValueOnce(new Error("database unavailable"));
        const res = response();

        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );

        expect(provider.cancel).toHaveBeenCalledWith(
            "instance-1", "runtime-execution-1", "Clarity could not persist runtime execution identity",
        );
        expect(res.statusCode).toBe(502);
        expect(dependencies.executeWorkflow).not.toHaveBeenCalled();
    });

    it("does not fall back to the legacy graph executor when provider resolution fails", async () => {
        const dependencies = deps({
            resolve: vi.fn(() => ({ ok: false, error: {
                code: "WORKFLOW_RUNTIME_PROVIDER_NOT_CONFIGURED",
                message: "xiron is not configured",
                retryable: false,
            } })),
            list: () => [],
        } as unknown as WorkflowRuntimeResolver);
        const res = response();

        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );

        expect(res.statusCode).toBe(503);
        expect(dependencies.executeWorkflow).not.toHaveBeenCalled();
    });
    it("does not mark startup failed when identity persistence and provider compensation both fail", async () => {
        const { provider, resolver } = runtime({
            cancel: vi.fn(async () => ({
                ok: false as const,
                error: { code: "RUNTIME_CANCEL_REJECTED", message: "provider unavailable", retryable: true },
            })),
        });
        const dependencies = deps(resolver);
        dependencies.attachRuntimeExecutionIdentity.mockRejectedValueOnce(new Error("database unavailable"));
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(provider.cancel).toHaveBeenCalledOnce();
        expect(dependencies.updateExecutionStatus).not.toHaveBeenCalledWith(
            expect.objectContaining({ status: "failed" }), "workflow-1",
        );
        expect(res.statusCode).toBe(502);
        expect(res.body).toMatchObject({
            error: "Runtime Cleanup Required", executionId: "execution-1",
            provider: "xiron", instanceId: "instance-1", runtimeExecutionId: "runtime-execution-1",
        });
    });

    it("keeps a durably identified execution reconcilable when status persistence and compensation fail", async () => {
        const { provider, resolver } = runtime({
            cancel: vi.fn(async () => ({
                ok: false as const,
                error: { code: "RUNTIME_CANCEL_REJECTED", message: "provider unavailable", retryable: true },
            })),
        });
        const dependencies = deps(resolver);
        dependencies.updateExecutionStatus.mockRejectedValueOnce(new Error("database unavailable"));
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(dependencies.attachRuntimeExecutionIdentity).toHaveBeenCalledOnce();
        expect(provider.cancel).toHaveBeenCalledOnce();
        expect(dependencies.updateExecutionStatus).toHaveBeenCalledTimes(1);
        expect(res.statusCode).toBe(502);
        expect(res.body).toMatchObject({
            error: "Runtime Outcome Pending Reconciliation",
            executionId: "execution-1", runtimeExecutionId: "runtime-execution-1",
        });
    });

    it("does not treat accepted-but-running cancellation as confirmed compensation", async () => {
        const { provider, resolver } = runtime({
            cancel: vi.fn(async () => success({
                id: "runtime-execution-1", instanceId: "instance-1",
                status: "running" as const, providerStatus: "cancellation_requested",
            })),
        });
        const dependencies = deps(resolver);
        dependencies.attachRuntimeExecutionIdentity.mockRejectedValueOnce(new Error("database unavailable"));
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(provider.cancel).toHaveBeenCalledOnce();
        expect(dependencies.updateExecutionStatus).not.toHaveBeenCalledWith(
            expect.objectContaining({ status: "failed" }), "workflow-1",
        );
        expect(res.statusCode).toBe(502);
        expect(res.body).toMatchObject({ error: "Runtime Cleanup Required", runtimeExecutionId: "runtime-execution-1" });
    });

    it("rejects cancellation confirmation for a different provider execution identity", async () => {
        const { provider, resolver } = runtime({
            cancel: vi.fn(async () => success({
                id: "other-execution", instanceId: "instance-1",
                status: "cancelled" as const, providerStatus: "cancelled",
            })),
        });
        const dependencies = deps(resolver);
        dependencies.attachRuntimeExecutionIdentity.mockRejectedValueOnce(new Error("database unavailable"));
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(provider.cancel).toHaveBeenCalledOnce();
        expect(res.statusCode).toBe(502);
        expect(res.body).toMatchObject({ error: "Runtime Cleanup Required", runtimeExecutionId: "runtime-execution-1" });
        expect(dependencies.updateExecutionStatus).not.toHaveBeenCalledWith(
            expect.objectContaining({ status: "failed" }), "workflow-1",
        );
    });

    it("recovers a cancelled startup race through the persisted cleanup worker intent", async () => {
        const { provider, resolver } = runtime({
            cancel: vi.fn(async () => success({
                id: "runtime-execution-1", instanceId: "instance-1",
                status: "running" as const, providerStatus: "cancellation_requested",
            })),
        });
        const dependencies = deps(resolver);
        dependencies.attachRuntimeExecutionIdentity.mockResolvedValueOnce({ status: "cancelled" });
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(provider.cancel).toHaveBeenCalledOnce();
        expect(res.statusCode).toBe(502);
        expect(res.body).toMatchObject({
            error: "Runtime Cleanup Required", executionId: "execution-1",
            runtimeExecutionId: "runtime-execution-1",
        });
    });

    it("returns cancelled only after provider confirms the exact execution is terminally cancelled", async () => {
        const { provider, resolver } = runtime();
        const dependencies = deps(resolver);
        dependencies.attachRuntimeExecutionIdentity.mockResolvedValueOnce({ status: "cancelled" });
        const res = response();
        await new DeployedExecutionService(dependencies as any).execute(
            { headers: {}, ip: "127.0.0.1" }, res as any, "deployment-1",
        );
        expect(provider.cancel).toHaveBeenCalledOnce();
        expect(res.statusCode).toBe(409);
        expect(res.body).toMatchObject({ error: "Execution Cancelled", status: "cancelled" });
    });

});
