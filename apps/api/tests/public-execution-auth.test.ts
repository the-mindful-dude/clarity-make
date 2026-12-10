import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeDeployedWorkflowController } from "../src/controllers/deploy.workflow.controller";
import { DeployedExecutionService } from "../src/application/deployed-execution.service";

const mocks = vi.hoisted(() => ({
    getDeploymentById: vi.fn(),
    createExecution: vi.fn(),
    addNodeToWorkflow: vi.fn(),
    getWorkflowGraph: vi.fn(),
    getGlobalVariables: vi.fn(),
    updateExecutionStatus: vi.fn(),
    saveDeployWorkflowData: vi.fn(),
    getDeploymentByWorkflowId: vi.fn(),
    getALLDeploymentByWorkflowId: vi.fn(),
    deleteDeploymentByWorkflowId: vi.fn(),
    executeWorkflow: vi.fn(),
    decryptSecret: vi.fn(),
    encryptSecret: vi.fn(),
    getWorkflowsByUser: vi.fn(async () => []),
    createWorkflow: vi.fn(),
    duplicateWorkflow: vi.fn(),
    deleteWorkflow: vi.fn(),
    updateWorkflowMetadata: vi.fn(),
    createWorkflowFromTemplate: vi.fn(),
    createWorkspace: vi.fn(),
    updateWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
    moveWorkflowToWorkspace: vi.fn(),
}));

vi.mock("@repo/db", () => ({
    createExecution: mocks.createExecution,
    addNodeToWorkflow: mocks.addNodeToWorkflow,
    getWorkflowGraph: mocks.getWorkflowGraph,
    getGlobalVariables: mocks.getGlobalVariables,
    createWorkflow: mocks.createWorkflow,
    duplicateWorkflow: mocks.duplicateWorkflow,
    deleteWorkflow: mocks.deleteWorkflow,
    updateWorkflowMetadata: mocks.updateWorkflowMetadata,
    createWorkflowFromTemplate: mocks.createWorkflowFromTemplate,
    createWorkspace: mocks.createWorkspace,
    updateWorkspace: mocks.updateWorkspace,
    deleteWorkspace: mocks.deleteWorkspace,
    moveWorkflowToWorkspace: mocks.moveWorkflowToWorkspace,
    deleteDeploymentByWorkflowId: mocks.deleteDeploymentByWorkflowId,
    getALLDeploymentByWorkflowId: mocks.getALLDeploymentByWorkflowId,
    getDeploymentById: mocks.getDeploymentById,
    getDeploymentByWorkflowId: mocks.getDeploymentByWorkflowId,
    getWorkflowsByUser: mocks.getWorkflowsByUser,
    getWorkspacesByUser: vi.fn(async () => []),
    saveDeployWorkflowData: mocks.saveDeployWorkflowData,
    updateExecutionStatus: mocks.updateExecutionStatus,
}));
vi.mock("@/composition/executeWorkflow", () => ({ executeWorkflow: mocks.executeWorkflow }));
vi.mock("../src/adapters/executionRepository.js", () => ({
    createExecution: mocks.createExecution,
    updateExecutionStatus: mocks.updateExecutionStatus,
}));
vi.mock("@repo/shared/server", () => ({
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
    nodes: [],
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
        expect(mocks.updateExecutionStatus).toHaveBeenCalledWith(
            expect.objectContaining({ status: "success", executionId: "execution-1" }),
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
