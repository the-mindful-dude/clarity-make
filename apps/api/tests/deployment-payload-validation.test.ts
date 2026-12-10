import { beforeEach, describe, expect, it, vi } from "vitest";
import { deployWorkflowController } from "../src/controllers/deploy.workflow.controller";
import { deployPayloadSchema } from "../src/schemas/deployment";

const mocks = vi.hoisted(() => ({
    saveDeployWorkflowData: vi.fn(),
    createExecution: vi.fn(),
    addNodeToWorkflow: vi.fn(),
    getWorkflowGraph: vi.fn(),
    getGlobalVariables: vi.fn(),
    deleteDeploymentByWorkflowId: vi.fn(),
    getALLDeploymentByWorkflowId: vi.fn(),
    getDeploymentById: vi.fn(),
    getDeploymentByWorkflowId: vi.fn(),
    updateExecutionStatus: vi.fn(),
    encryptSecret: vi.fn(),
    decryptSecret: vi.fn(),
    authenticate: vi.fn(),
    executeWorkflow: vi.fn(),
    getWorkflowsByUser: vi.fn(async () => []),
    createWorkspace: vi.fn(),
    updateWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
    moveWorkflowToWorkspace: vi.fn(),
    createWorkflow: vi.fn(),
    duplicateWorkflow: vi.fn(),
    deleteWorkflow: vi.fn(),
    updateWorkflowMetadata: vi.fn(),
    createWorkflowFromTemplate: vi.fn(),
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
vi.mock("@repo/core/server", async (importOriginal) => ({
    ...await importOriginal<typeof import("@repo/core/server")>(),
    supabaseTokenAuthenticator: { authenticate: mocks.authenticate },
    createSupabaseAccessTokenAuthenticator: () => ({ authenticate: mocks.authenticate }),
}));
vi.mock("@/composition/executeWorkflow", () => ({ executeWorkflow: mocks.executeWorkflow }));
vi.mock("@repo/shared/server", () => ({
    encryptSecret: mocks.encryptSecret,
    decryptSecret: mocks.decryptSecret,
}));

function makeResponse() {
    return {
        statusCode: 200,
        body: undefined as unknown,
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

function makeRequest(body: unknown, workflowId = "workflow-1") {
    return {
        params: { workflowId },
        headers: { authorization: "Bearer token" },
        body,
    } as any;
}

function validPayload(overrides: Record<string, unknown> = {}) {
    return {
        name: "Deployed",
        private: false,
        nodes: [{ id: "n1", type: "Network.Http", config: { url: "https://example.com" }, positionX: 1 }],
        edges: [],
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticate.mockResolvedValue({
        ok: true,
        value: { actorId: "owner-1", issuer: "supabase" },
    });
    mocks.encryptSecret.mockImplementation((value: string) => `encrypted:${value}`);
    mocks.saveDeployWorkflowData.mockImplementation(async () => ({ id: "deployment-1" }));
});

describe("deployment payload schema", () => {
    it("accepts a well-formed payload and preserves extra graph fields", () => {
        const result = deployPayloadSchema.safeParse(validPayload());

        expect(result.success).toBe(true);
        if (!result.success) return;
        expect(result.data.nodes[0]).toMatchObject({ positionX: 1 });
        expect(result.data.private).toBe(false);
    });

    it("rejects a payload with no nodes or non-array nodes", () => {
        expect(deployPayloadSchema.safeParse(validPayload({ nodes: [] })).success).toBe(false);
        expect(deployPayloadSchema.safeParse(validPayload({ nodes: "nope" })).success).toBe(false);
        expect(deployPayloadSchema.safeParse({ name: "X", private: false, edges: [] }).success).toBe(false);
    });

    it("rejects malformed nodes, edges and field types", () => {
        expect(deployPayloadSchema.safeParse(validPayload({ nodes: [{ type: "X" }] })).success).toBe(false);
        expect(
            deployPayloadSchema.safeParse(
                validPayload({ edges: [{ id: "e1", source: "n1" }] }),
            ).success,
        ).toBe(false);
        expect(deployPayloadSchema.safeParse(validPayload({ private: "yes" })).success).toBe(false);
        expect(deployPayloadSchema.safeParse(validPayload({ secretKey: 42 })).success).toBe(false);
    });

    it("rejects prototype-sensitive node IDs", () => {
        for (const id of ["__proto__", "constructor", "prototype"]) {
            expect(deployPayloadSchema.safeParse(validPayload({
                nodes: [{id, type: "Trigger.Manual"}]
            })).success).toBe(false);
        }
    });

    it("rejects duplicate node IDs before persistence", () => {
        const payload = validPayload({
            nodes: [
                {id: "duplicate", type: "Trigger.Manual"},
                {id: "duplicate", type: "Utility.Output"}
            ]
        });
        const result = deployPayloadSchema.safeParse(payload);

        expect(result.success).toBe(false);
        if (!result.success) {
            expect(result.error.issues).toContainEqual(expect.objectContaining({
                path: ["nodes", 1, "id"],
                message: "Node IDs must be unique within a workflow graph"
            }));
        }
    });

    it("rejects edges that reference nodes absent from the graph", () => {
        const payload = validPayload({
            edges: [{ id: "e1", source: "n1", target: "missing-node" }],
        });

        expect(deployPayloadSchema.safeParse(payload).success).toBe(false);
    });

    it("defaults an omitted private flag to a private deployment", () => {
        const result = deployPayloadSchema.safeParse(validPayload({ private: undefined }));

        expect(result.success).toBe(false);
        if (result.success) return;
        expect(result.error.issues.some((issue) => issue.path.includes("secretKey"))).toBe(true);

        const withKey = deployPayloadSchema.safeParse(
            validPayload({ private: undefined, secretKey: "secret" }),
        );
        expect(withKey.success).toBe(true);
        if (withKey.success) expect(withKey.data.private).toBe(true);
    });

    it("requires a secret key for private deployments but not public deployments", () => {
        expect(deployPayloadSchema.safeParse(validPayload({ private: true })).success).toBe(false);
        expect(
            deployPayloadSchema.safeParse(validPayload({ private: true, secretKey: "secret" })).success,
        ).toBe(true);
        expect(deployPayloadSchema.safeParse(validPayload({ private: false })).success).toBe(true);
    });

    it("bounds oversized payloads", () => {
        expect(
            deployPayloadSchema.safeParse(validPayload({ name: "x".repeat(300) })).success,
        ).toBe(false);
        expect(
            deployPayloadSchema.safeParse(
                validPayload({ nodes: Array.from({ length: 5000 }, (_, index) => ({ id: `n${index}`, type: "X" })) }),
            ).success,
        ).toBe(false);
    });
});

describe("deployment controller payload validation", () => {
    it("returns 400 and does not persist a malformed payload", async () => {
        const response = makeResponse();

        await deployWorkflowController(makeRequest({ name: "X", private: false, nodes: "bad", edges: [] }), response);

        expect(response.statusCode).toBe(400);
        expect(response.body).toEqual({ error: "Invalid deployment payload" });
        expect(mocks.saveDeployWorkflowData).not.toHaveBeenCalled();
    });

    it("still persists a valid public deployment with the frozen response shape", async () => {
        const response = makeResponse();

        await deployWorkflowController(makeRequest(validPayload()), response);

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ id: "deployment-1" });
        expect(mocks.saveDeployWorkflowData).toHaveBeenCalledTimes(1);
        const [workflowId, data] = mocks.saveDeployWorkflowData.mock.calls[0];
        expect(workflowId).toBe("workflow-1");
        expect(data).toMatchObject({
            userId: "owner-1",
            name: "Deployed",
            private: false,
            secretKey: null,
            isActive: true,
        });
    });

    it("rejects an omitted private flag when no secret key is supplied", async () => {
        const response = makeResponse();
        const payload = validPayload();
        delete payload.private;

        await deployWorkflowController(makeRequest(payload), response);

        expect(response.statusCode).toBe(400);
        expect(mocks.saveDeployWorkflowData).not.toHaveBeenCalled();
        expect(mocks.encryptSecret).not.toHaveBeenCalled();
    });

    it("defaults an omitted private flag to private and encrypts its supplied key", async () => {
        const response = makeResponse();
        const payload = validPayload({ private: undefined, secretKey: "plaintext-secret" });

        await deployWorkflowController(makeRequest(payload), response);

        expect(response.statusCode).toBe(200);
        expect(mocks.encryptSecret).toHaveBeenCalledWith("plaintext-secret");
        const [, data] = mocks.saveDeployWorkflowData.mock.calls[0];
        expect(data.private).toBe(true);
        expect(data.secretKey).toBe("encrypted:plaintext-secret");
    });

    it("returns not found when the workflow is not owned by the authenticated user", async () => {
        const response = makeResponse();
        const ownershipError = new Error("Workflow not found or unauthorized");
        ownershipError.name = "DeploymentOwnershipError";
        mocks.saveDeployWorkflowData.mockRejectedValueOnce(ownershipError);

        await deployWorkflowController(makeRequest(validPayload()), response);

        expect(response.statusCode).toBe(404);
        expect(response.body).toEqual({ error: "Workflow not found or unauthorized" });
    });

    it("encrypts the key for a valid private deployment", async () => {
        const response = makeResponse();

        await deployWorkflowController(
            makeRequest(validPayload({ private: true, secretKey: "plaintext-secret" })),
            response,
        );

        expect(response.statusCode).toBe(200);
        expect(mocks.encryptSecret).toHaveBeenCalledWith("plaintext-secret");
        const [, data] = mocks.saveDeployWorkflowData.mock.calls[0];
        expect(data.secretKey).toBe("encrypted:plaintext-secret");
        expect(data.private).toBe(true);
    });
});
