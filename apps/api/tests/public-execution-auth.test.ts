import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeDeployedWorkflowController } from "../src/controllers/deploy.workflow.controller";
import { DeployedExecutionService } from "../src/application/deployed-execution.service";

const mocks = vi.hoisted(() => ({
    getDeploymentById: vi.fn(),
    createExecution: vi.fn(),
    updateExecutionStatus: vi.fn(),
    attachRuntimeExecutionIdentity: vi.fn(),
    saveDeployWorkflowData: vi.fn(),
    getDeploymentByWorkflowId: vi.fn(),
    getALLDeploymentByWorkflowId: vi.fn(),
    deleteDeploymentByWorkflowId: vi.fn(),
    executeWorkflow: vi.fn(),
    decryptSecret: vi.fn(),
    encryptSecret: vi.fn(),
}));

vi.mock("@neuron/db", () => ({
    createExecution: mocks.createExecution,
    deleteDeploymentByWorkflowId: mocks.deleteDeploymentByWorkflowId,
    getALLDeploymentByWorkflowId: mocks.getALLDeploymentByWorkflowId,
    getDeploymentById: mocks.getDeploymentById,
    getDeploymentByWorkflowId: mocks.getDeploymentByWorkflowId,
    saveDeployWorkflowData: mocks.saveDeployWorkflowData,
    updateExecutionStatus: mocks.updateExecutionStatus,
    attachRuntimeExecutionIdentity: mocks.attachRuntimeExecutionIdentity,
}));
vi.mock("@neuron/auth", () => ({ supabase: { auth: { getUser: vi.fn() } } }));
vi.mock("@/composition/executeWorkflow", () => ({ executeWorkflow: mocks.executeWorkflow }));
vi.mock("../src/adapters/credentialSecretReader.js", () => ({
    credentialSecretReader: {
        decryptDeploymentSecret: vi.fn(async (value: string) => value),
    },
}));
vi.mock("@neuron/shared/server", () => ({
    decryptSecret: mocks.decryptSecret,
    encryptSecret: mocks.encryptSecret,
}));

type FakeResponse = {
    statusCode: number;
    body: unknown;
    set(name: string, value: string): FakeResponse;
    status(code: number): FakeResponse;
    json(payload: unknown): FakeResponse;
};

function makeResponse(): FakeResponse {
    return {
        statusCode: 200,
        body: undefined,
        set() {
            return this;
        },
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: unknown) {
            this.body = payload;
            return this;
        },
    };
}

const DEPLOYMENT = {
    id: "deployment-1",
    workflowId: "workflow-1",
    userId: "owner-1",
    private: true,
    secretKey: "master-secret",
    nodes: [{ id: "node-1", type: "trigger", config: {} }],
    edges: [],
    isActive: true,
};

beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDeploymentById.mockResolvedValue(DEPLOYMENT);
    mocks.createExecution.mockResolvedValue({ id: "execution-1" });
    mocks.updateExecutionStatus.mockResolvedValue(undefined);
    mocks.decryptSecret.mockImplementation((value: string) => value);
    mocks.executeWorkflow.mockResolvedValue({
        response: { status: 200, body: { ok: true } },
        nodesContext: {},
    });
});

describe("public execution secret header contract", () => {
    it("rejects a private deployment when the key is supplied only via the api_key query string", async () => {
        const response = makeResponse();
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: {},
            query: { api_key: DEPLOYMENT.secretKey },
            body: {},
        };

        await executeDeployedWorkflowController(request as any, response as any);

        expect(response.statusCode).toBe(401);
        expect(response.body).toEqual({
            success: false,
            error: "Authentication Required",
            message: "Missing 'X-Neuron-Key' header.",
        });
        expect(mocks.executeWorkflow).not.toHaveBeenCalled();
        expect(mocks.createExecution).not.toHaveBeenCalled();
    });

    it("accepts the key via the X-Neuron-Key header and keeps the frozen 200 response shape", async () => {
        const response = makeResponse();
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: { "x-neuron-key": DEPLOYMENT.secretKey },
            query: {},
            body: {},
        };

        await executeDeployedWorkflowController(request as any, response as any);

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ ok: true });
        expect(mocks.executeWorkflow).toHaveBeenCalledTimes(1);
        expect(mocks.updateExecutionStatus).toHaveBeenNthCalledWith(1,
            expect.objectContaining({status: "running", executionId: "execution-1"}),
            DEPLOYMENT.workflowId,
        );
        expect(mocks.updateExecutionStatus).toHaveBeenNthCalledWith(2,
            expect.objectContaining({status: "success", executionId: "execution-1"}),
            DEPLOYMENT.workflowId,
        );
    });

    it("does not let an api_key query value rescue an incorrect header", async () => {
        const response = makeResponse();
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: { "x-neuron-key": "wrong-key" },
            query: { api_key: DEPLOYMENT.secretKey },
            body: {},
        };

        await executeDeployedWorkflowController(request as any, response as any);

        expect(response.statusCode).toBe(403);
        expect(response.body).toEqual({
            success: false,
            error: "Invalid Identity",
            message: "The provided secret key is incorrect or tampered with.",
        });
        expect(mocks.executeWorkflow).not.toHaveBeenCalled();
    });

    it("ignores a supplied api_key query value for a valid header request", async () => {
        const response = makeResponse();
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: { "x-neuron-key": DEPLOYMENT.secretKey },
            query: { api_key: "attacker-controlled" },
            body: {},
        };

        await executeDeployedWorkflowController(request as any, response as any);

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ ok: true });
    });
});

describe("explicit public visibility (D-19)", () => {
    it("requires the header key when visibility is not explicitly public", async () => {
        const response = makeResponse();
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: {},
            query: {},
            body: {},
        };
        mocks.getDeploymentById.mockResolvedValue({ ...DEPLOYMENT, private: undefined });

        await executeDeployedWorkflowController(request as any, response as any);

        expect(response.statusCode).toBe(401);
        expect(response.body).toEqual({
            success: false,
            error: "Authentication Required",
            message: "Missing 'X-Neuron-Key' header.",
        });
        expect(mocks.executeWorkflow).not.toHaveBeenCalled();
        expect(mocks.createExecution).not.toHaveBeenCalled();
    });

    it.each([
        ["missing owner identity", { userId: undefined }],
        ["missing workflow identity", { workflowId: undefined }],
        ["missing graph nodes", { nodes: undefined }],
        ["non-array graph edges", { edges: {} }],
    ])("rejects a public deployment with %s before execution", async (_label, override) => {
        const response = makeResponse();
        mocks.getDeploymentById.mockResolvedValue({ ...DEPLOYMENT, private: false, ...override });
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: {},
            query: {},
            body: {},
        };

        await executeDeployedWorkflowController(request as any, response as any);

        expect(response.statusCode).toBe(403);
        expect(response.body).toEqual({
            success: false,
            error: "Invalid Deployment",
            message: "The deployment identity or workflow graph is unavailable or invalid.",
        });
        expect(mocks.createExecution).not.toHaveBeenCalled();
        expect(mocks.executeWorkflow).not.toHaveBeenCalled();
    });

    it("executes a deployment explicitly marked public without a key", async () => {
        const response = makeResponse();
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: {},
            query: {},
            body: {},
        };
        mocks.getDeploymentById.mockResolvedValue({ ...DEPLOYMENT, private: false });

        await executeDeployedWorkflowController(request as any, response as any);

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ ok: true });
        expect(mocks.executeWorkflow).toHaveBeenCalledTimes(1);
    });
});

describe("public execution audit", () => {
    function makeService(audit: ReturnType<typeof vi.fn>) {
        const deps: any = {
            executeWorkflow: mocks.executeWorkflow,
            getDeploymentById: mocks.getDeploymentById,
            createExecution: mocks.createExecution,
            updateExecutionStatus: mocks.updateExecutionStatus,
            decryptDeploymentSecret: async (value: string) => value,
            auditPublicExecution: audit,
        };
        return new DeployedExecutionService(deps);
    }

    it("emits one structured audit event without secrets for a public execution", async () => {
        const audit = vi.fn();
        mocks.getDeploymentById.mockResolvedValue({ ...DEPLOYMENT, private: false });
        const secret = "nr_live_supersecretvalue";
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: { "x-neuron-key": secret },
            query: { api_key: secret },
            body: { password: secret },
            ip: "203.0.113.44",
        };
        const response = makeResponse();

        await makeService(audit).execute(request as any, response as any, DEPLOYMENT.id);

        expect(response.statusCode).toBe(200);
        expect(audit).toHaveBeenCalledTimes(1);
        expect(audit.mock.calls[0][0]).toMatchObject({
            event: "public_execution",
            deploymentId: DEPLOYMENT.id,
            workflowId: DEPLOYMENT.workflowId,
            executionId: "execution-1",
            clientIp: "203.0.113.44",
        });
        expect(JSON.stringify(audit.mock.calls)).not.toContain(secret);
    });

    it.each([
        ["missing owner identity", { userId: undefined }],
        ["missing deployment row identity", { id: undefined }],
    ])("rejects a private deployment with %s before decryption", async (_label, override) => {
        const response = makeResponse();
        mocks.getDeploymentById.mockResolvedValue({ ...DEPLOYMENT, ...override });
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: { "x-neuron-key": "provided-key" },
            query: {},
            body: {},
        };

        await executeDeployedWorkflowController(request as any, response as any);

        expect(response.statusCode).toBe(403);
        expect(mocks.executeWorkflow).not.toHaveBeenCalled();
        expect(mocks.createExecution).not.toHaveBeenCalled();
    });

    it("rejects a private deployment with a missing stored credential before decryption", async () => {
        const response = makeResponse();
        mocks.getDeploymentById.mockResolvedValue({ ...DEPLOYMENT, secretKey: null });
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: { "x-neuron-key": "provided-key" },
            query: {},
            body: {},
        };

        await executeDeployedWorkflowController(request as any, response as any);

        expect(response.statusCode).toBe(403);
        expect(response.body).toEqual({
            success: false,
            error: "Invalid Identity",
            message: "The deployment credential is unavailable or invalid.",
        });
        expect(mocks.executeWorkflow).not.toHaveBeenCalled();
        expect(mocks.createExecution).not.toHaveBeenCalled();
    });

    it("does not emit a public audit event for a private execution", async () => {
        const audit = vi.fn();
        mocks.getDeploymentById.mockResolvedValue(DEPLOYMENT);
        const request = {
            params: { deploymentId: DEPLOYMENT.id },
            headers: { "x-neuron-key": DEPLOYMENT.secretKey },
            query: {},
            body: {},
            ip: "203.0.113.44",
        };
        const response = makeResponse();

        await makeService(audit).execute(request as any, response as any, DEPLOYMENT.id);

        expect(response.statusCode).toBe(200);
        expect(audit).not.toHaveBeenCalled();
    });
});

describe("deployment secret reader enforcement", () => {
    it("fails closed instead of falling back to legacy process-key decryption", async () => {
        const service = new DeployedExecutionService({
            executeWorkflow: mocks.executeWorkflow,
            getDeploymentById: mocks.getDeploymentById,
            createExecution: mocks.createExecution,
            updateExecutionStatus: mocks.updateExecutionStatus,
        } as any);
        const response = makeResponse();
        const request = {
            headers: { "x-neuron-key": DEPLOYMENT.secretKey },
            ip: "192.0.2.10",
        };

        await service.execute(request as any, response as any, DEPLOYMENT.id);

        expect(response.statusCode).toBe(403);
        expect(mocks.executeWorkflow).not.toHaveBeenCalled();
        expect(mocks.createExecution).not.toHaveBeenCalled();
        expect(mocks.decryptSecret).not.toHaveBeenCalled();
    });
});

describe("private authentication lockout", () => {
    const LOCKED_DEPLOYMENT = { ...DEPLOYMENT, id: "deployment-lockout" };

    function makeRequest() {
        return {
            params: { deploymentId: LOCKED_DEPLOYMENT.id },
            headers: { "x-neuron-key": "wrong-key" },
            query: {},
            body: {},
            ip: "198.51.100.77",
        };
    }

    it("throttles repeated failed key attempts and keeps the timing-safe success path", async () => {
        const statuses: number[] = [];
        for (let attempt = 0; attempt < 5; attempt += 1) {
            mocks.getDeploymentById.mockResolvedValue(LOCKED_DEPLOYMENT);
            const response = makeResponse();
            await executeDeployedWorkflowController(makeRequest() as any, response as any);
            statuses.push(response.statusCode);
        }
        expect(statuses).toEqual([403, 403, 403, 403, 403]);

        const lockedResponse = makeResponse();
        await executeDeployedWorkflowController(makeRequest() as any, lockedResponse as any);
        expect(lockedResponse.statusCode).toBe(429);
        expect(lockedResponse.body).toEqual({
            success: false,
            error: "Too Many Requests",
            message: "Too many failed authentication attempts. Please wait a moment.",
        });
        expect(mocks.executeWorkflow).not.toHaveBeenCalled();

        const unrelatedDeployment = { ...DEPLOYMENT, id: "deployment-unrelated" };
        mocks.getDeploymentById.mockResolvedValue(unrelatedDeployment);
        const unrelatedResponse = makeResponse();
        const unrelatedRequest = {
            params: { deploymentId: unrelatedDeployment.id },
            headers: { "x-neuron-key": unrelatedDeployment.secretKey },
            query: {},
            body: {},
            ip: "198.51.100.99",
        };
        await executeDeployedWorkflowController(unrelatedRequest as any, unrelatedResponse as any);
        expect(unrelatedResponse.statusCode).toBe(200);
        expect(mocks.executeWorkflow).toHaveBeenCalledTimes(1);
    });
});
