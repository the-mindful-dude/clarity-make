import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deployWorkflowController } from "../src/controllers/deploy.workflow.controller";
import { deployPayloadSchema } from "../src/schemas/deployment";

const mocks = vi.hoisted(() => ({
    saveDeployWorkflowData: vi.fn(),
    createExecution: vi.fn(),
    deleteDeploymentByWorkflowId: vi.fn(),
    getALLDeploymentByWorkflowId: vi.fn(),
    getDeploymentById: vi.fn(),
    getDeploymentByWorkflowId: vi.fn(),
    updateExecutionStatus: vi.fn(),
    encryptDeploymentSecret: vi.fn(),
    encryptSecret: vi.fn((value: string) => `legacy:${value}`),
    decryptSecret: vi.fn(),
    getUser: vi.fn(),
    executeWorkflow: vi.fn(),
}));

vi.mock("@neuron/db", () => ({
    createExecution: mocks.createExecution,
    deleteDeploymentByWorkflowId: mocks.deleteDeploymentByWorkflowId,
    getALLDeploymentByWorkflowId: mocks.getALLDeploymentByWorkflowId,
    getDeploymentById: mocks.getDeploymentById,
    getDeploymentByWorkflowId: mocks.getDeploymentByWorkflowId,
    saveDeployWorkflowData: mocks.saveDeployWorkflowData,
    updateExecutionStatus: mocks.updateExecutionStatus,
}));
vi.mock("@neuron/auth", () => ({ supabase: { auth: { getUser: mocks.getUser } } }));
vi.mock("@/composition/executeWorkflow", () => ({ executeWorkflow: mocks.executeWorkflow }));
vi.mock("@neuron/shared/server", () => ({ encryptSecret: mocks.encryptSecret }));
vi.mock("../src/adapters/credentialSecretReader.js", () => ({
    credentialSecretReader: { encryptDeploymentSecret: mocks.encryptDeploymentSecret }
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
    vi.stubEnv("SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS", "true");
    mocks.getUser.mockResolvedValue({ data: { user: { id: "owner-1" } }, error: null });
    mocks.encryptDeploymentSecret.mockImplementation(async (value: string) => `v1:${value}`);
    mocks.saveDeployWorkflowData.mockImplementation(async () => ({
        id: "deployment-1",
        workflowId: "workflow-1",
        name: "Deployed",
        private: false,
        isActive: true,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        secretKey: "must-not-be-returned",
        nodes: [{ id: "n1" }],
        edges: [],
    }));
});

afterEach(() => vi.unstubAllEnvs());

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


    it("requires version number and runtime provider as an inseparable deployment pin", () => {
        expect(deployPayloadSchema.safeParse(validPayload({
            workflowVersionNumber: 7,
        })).success).toBe(false);
        expect(deployPayloadSchema.safeParse(validPayload({
            runtimeProviderId: "xiron",
        })).success).toBe(false);
        expect(deployPayloadSchema.safeParse(validPayload({
            workflowVersionNumber: 7,
            runtimeProviderId: "xiron",
        })).success).toBe(true);
        expect(deployPayloadSchema.safeParse(validPayload({
            workflowVersionNumber: 0,
            runtimeProviderId: "xiron",
        })).success).toBe(false);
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
        expect(response.body).toEqual({
            id: "deployment-1",
            workflowId: "workflow-1",
            name: "Deployed",
            private: false,
            isActive: true,
            createdAt: new Date("2026-01-01T00:00:00.000Z"),
            updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        });
        expect(response.body).not.toHaveProperty("secretKey");
        expect(response.body).not.toHaveProperty("nodes");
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


    it("passes explicit immutable version and runtime provider pins to persistence", async () => {
        const response = makeResponse();
        await deployWorkflowController(makeRequest(validPayload({
            workflowVersionNumber: 7,
            runtimeProviderId: "xiron",
        })), response);

        expect(response.statusCode).toBe(200);
        const [, data] = mocks.saveDeployWorkflowData.mock.calls[0];
        expect(data).toMatchObject({
            workflowVersionNumber: 7,
            runtimeProviderId: "xiron",
        });
    });

    it("rejects incomplete runtime pin requests before persistence", async () => {
        const response = makeResponse();
        await deployWorkflowController(makeRequest(validPayload({
            workflowVersionNumber: 7,
        })), response);
        expect(response.statusCode).toBe(400);
        expect(mocks.saveDeployWorkflowData).not.toHaveBeenCalled();
    });


    it("returns conflict when the selected immutable runtime version is not registered", async () => {
        const response = makeResponse();
        const pinError = new Error("The requested workflow version has no registered artifact for this runtime provider");
        pinError.name = "DeploymentRuntimePinError";
        mocks.saveDeployWorkflowData.mockRejectedValueOnce(pinError);
        await deployWorkflowController(makeRequest(validPayload({
            workflowVersionNumber: 7,
            runtimeProviderId: "xiron",
        })), response);
        expect(response.statusCode).toBe(409);
        expect(response.body).toMatchObject({
            error: "Deployment version is not ready",
            message: expect.stringContaining("no registered artifact"),
        });
    });

    it("rejects an omitted private flag when no secret key is supplied", async () => {
        const response = makeResponse();
        const payload = validPayload();
        delete payload.private;

        await deployWorkflowController(makeRequest(payload), response);

        expect(response.statusCode).toBe(400);
        expect(mocks.saveDeployWorkflowData).not.toHaveBeenCalled();
        expect(mocks.encryptDeploymentSecret).not.toHaveBeenCalled();
    });

    it("defaults an omitted private flag to private and encrypts its supplied key", async () => {
        const response = makeResponse();
        const payload = validPayload({ private: undefined, secretKey: "plaintext-secret" });

        await deployWorkflowController(makeRequest(payload), response);

        expect(response.statusCode).toBe(200);
        expect(mocks.encryptDeploymentSecret).toHaveBeenCalledWith("plaintext-secret", "owner-1", expect.any(String));
        const [, data] = mocks.saveDeployWorkflowData.mock.calls[0];
        expect(data.private).toBe(true);
        expect(data.id).toEqual(expect.any(String));
        expect(data.secretKey).toBe("v1:plaintext-secret");
        expect(mocks.encryptDeploymentSecret.mock.calls[0]![2]).toBe(data.id);
    });

    it("retains legacy writes until every API replica has dual-format readers", async () => {
        vi.stubEnv("SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS", "false");
        const response = makeResponse();

        await deployWorkflowController(
            makeRequest(validPayload({ private: true, secretKey: "rolling-upgrade-secret" })),
            response,
        );

        expect(response.statusCode).toBe(200);
        expect(mocks.encryptSecret).toHaveBeenCalledWith("rolling-upgrade-secret");
        expect(mocks.encryptDeploymentSecret).not.toHaveBeenCalled();
        const [, data] = mocks.saveDeployWorkflowData.mock.calls[0];
        expect(data.secretKey).toBe("legacy:rolling-upgrade-secret");
        expect(data.id).toEqual(expect.any(String));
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
        expect(mocks.encryptDeploymentSecret).toHaveBeenCalledWith("plaintext-secret", "owner-1", expect.any(String));
        const [, data] = mocks.saveDeployWorkflowData.mock.calls[0];
        expect(data.secretKey).toBe("v1:plaintext-secret");
        expect(data.private).toBe(true);
        expect(data.id).toEqual(expect.any(String));
        expect(mocks.encryptDeploymentSecret.mock.calls[0]![2]).toBe(data.id);
    });
});
