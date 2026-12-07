import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    updateExecutionStatusController,
} from "../src/controllers/execution.controller";
import {
    createExecutionLogController,
} from "../src/controllers/execution.logs.controller";

const dbMocks = vi.hoisted(() => ({
    createExecution: vi.fn(),
    getExecutionsByUser: vi.fn(),
    getExecutionsByWorkflow: vi.fn(),
    getExecutionById: vi.fn(),
    updateExecutionStatus: vi.fn(),
    deleteExecution: vi.fn(),
    deleteExecutionsByWorkflow: vi.fn(),
    getExecutionMetrics: vi.fn(),
    getRecentExecutions: vi.fn(),
    createExecutionLog: vi.fn(),
    updateExecutionLog: vi.fn(),
    getExecutionLogsByExecutionId: vi.fn(),
    deleteExecutionLogsByExecutionId: vi.fn(),
}));

vi.mock("@neuron/db", () => dbMocks);
vi.mock("../src/adapters/executionRepository.js", () => ({
    createExecution: dbMocks.createExecution,
    updateExecutionStatus: (params: unknown, workflowId?: string) =>
        workflowId === undefined
            ? dbMocks.updateExecutionStatus(params)
            : dbMocks.updateExecutionStatus(params, workflowId),
}));

const EXECUTION_ID = "execution-1";
const WORKFLOW_ID = "workflow-1";
const RUNTIME_USER_ID = "runtime-user-1";

const INTERNAL_USER = {
    id: RUNTIME_USER_ID,
    role: "internal_runtime",
    app_metadata: { role: "internal_runtime" },
};
const APP_METADATA_INTERNAL_USER = {
    id: RUNTIME_USER_ID,
    role: "authenticated",
    app_metadata: { role: "internal_runtime" },
};
const EXTERNAL_USER = {
    id: "external-user-1",
    role: "authenticated",
    app_metadata: { role: "authenticated" },
};

const UPDATED_EXECUTION = {
    id: EXECUTION_ID,
    status: "success",
    result: { ok: true },
};
const CREATED_LOG = {
    id: "log-1",
    executionId: EXECUTION_ID,
    userId: RUNTIME_USER_ID,
    status: "running",
};

type FakeResponse = {
    statusCode: number;
    body: unknown;
    status(code: number): FakeResponse;
    json(payload: unknown): FakeResponse;
};

function makeResponse(): FakeResponse {
    return {
        statusCode: 200,
        body: undefined,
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

function makeStatusRequest(user: unknown, body: Record<string, unknown>) {
    return {
        user,
        params: { executionId: EXECUTION_ID },
        headers: { "x-neuron-role": "internal_runtime" },
        body,
    } as any;
}

function makeLogRequest(user: unknown, body: Record<string, unknown>) {
    return {
        user,
        params: {},
        headers: { "x-neuron-role": "internal_runtime" },
        body,
    } as any;
}

const VALID_STATUS_BODY = {
    status: "success",
    finishedAt: "2026-11-28T12:00:00.000Z",
    result: { ok: true },
};

const VALID_LOG_BODY = {
    executionId: EXECUTION_ID,
    workflowId: WORKFLOW_ID,
    nodeId: "node-1",
    nodeType: "http",
    nodeLabel: "HTTP node",
    input: { value: 1 },
    order: 0,
};

beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.updateExecutionStatus.mockResolvedValue(UPDATED_EXECUTION);
    dbMocks.createExecutionLog.mockResolvedValue(CREATED_LOG);
});

describe("execution status telemetry mutation authorization", () => {
    it("rejects an unauthenticated status write before touching the repository", async () => {
        const response = makeResponse();

        await updateExecutionStatusController(
            makeStatusRequest(undefined, VALID_STATUS_BODY),
            response as any,
        );

        expect(response.statusCode).toBe(401);
        expect(dbMocks.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("rejects an external authenticated caller even when the body and headers claim the internal role", async () => {
        const response = makeResponse();

        await updateExecutionStatusController(
            makeStatusRequest(EXTERNAL_USER, {
                ...VALID_STATUS_BODY,
                role: "internal_runtime",
                app_metadata: { role: "internal_runtime" },
            }),
            response as any,
        );

        expect(response.statusCode).toBe(403);
        expect(dbMocks.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("allows the internal runtime role and keeps the 200 success shape", async () => {
        const response = makeResponse();

        await updateExecutionStatusController(
            makeStatusRequest(INTERNAL_USER, VALID_STATUS_BODY),
            response as any,
        );

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual(UPDATED_EXECUTION);
        expect(dbMocks.updateExecutionStatus).toHaveBeenCalledWith({
            executionId: EXECUTION_ID,
            userId: RUNTIME_USER_ID,
            status: "success",
            finishedAt: new Date(VALID_STATUS_BODY.finishedAt),
            result: { ok: true },
        });
    });

    it("accepts the internal role from the authenticated user's app_metadata claim", async () => {
        const response = makeResponse();

        await updateExecutionStatusController(
            makeStatusRequest(APP_METADATA_INTERNAL_USER, VALID_STATUS_BODY),
            response as any,
        );

        expect(response.statusCode).toBe(200);
        expect(dbMocks.updateExecutionStatus).toHaveBeenCalledTimes(1);
    });

    it("rejects a status outside the execution_status enum", async () => {
        const response = makeResponse();

        await updateExecutionStatusController(
            makeStatusRequest(INTERNAL_USER, { ...VALID_STATUS_BODY, status: "bogus" }),
            response as any,
        );

        expect(response.statusCode).toBe(400);
        expect(dbMocks.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("rejects an invalid finishedAt timestamp", async () => {
        const response = makeResponse();

        await updateExecutionStatusController(
            makeStatusRequest(INTERNAL_USER, {
                ...VALID_STATUS_BODY,
                finishedAt: "not-a-date",
            }),
            response as any,
        );

        expect(response.statusCode).toBe(400);
        expect(dbMocks.updateExecutionStatus).not.toHaveBeenCalled();
    });

    it("rejects a result that cannot be serialized as JSON", async () => {
        const response = makeResponse();
        const circular: Record<string, unknown> = {};
        circular.self = circular;

        await updateExecutionStatusController(
            makeStatusRequest(INTERNAL_USER, { ...VALID_STATUS_BODY, result: circular }),
            response as any,
        );

        expect(response.statusCode).toBe(400);
        expect(dbMocks.updateExecutionStatus).not.toHaveBeenCalled();
    });
});

describe("execution log telemetry mutation authorization", () => {
    it("rejects an unauthenticated log write before touching the repository", async () => {
        const response = makeResponse();

        await createExecutionLogController(
            makeLogRequest(undefined, VALID_LOG_BODY),
            response as any,
        );

        expect(response.statusCode).toBe(401);
        expect(dbMocks.createExecutionLog).not.toHaveBeenCalled();
    });

    it("rejects an external authenticated caller even when the body and headers claim the internal role", async () => {
        const response = makeResponse();

        await createExecutionLogController(
            makeLogRequest(EXTERNAL_USER, {
                ...VALID_LOG_BODY,
                role: "internal_runtime",
                app_metadata: { role: "internal_runtime" },
            }),
            response as any,
        );

        expect(response.statusCode).toBe(403);
        expect(dbMocks.createExecutionLog).not.toHaveBeenCalled();
    });

    it("allows the internal runtime role and keeps the 201 success shape", async () => {
        const response = makeResponse();

        await createExecutionLogController(
            makeLogRequest(INTERNAL_USER, VALID_LOG_BODY),
            response as any,
        );

        expect(response.statusCode).toBe(201);
        expect(response.body).toEqual(CREATED_LOG);
        expect(dbMocks.createExecutionLog).toHaveBeenCalledWith({
            executionId: EXECUTION_ID,
            workflowId: WORKFLOW_ID,
            userId: RUNTIME_USER_ID,
            nodeId: "node-1",
            nodeType: "http",
            nodeLabel: "HTTP node",
            status: "running",
            input: { value: 1 },
            startedAt: expect.any(Date),
            order: 0,
        });
    });

    it("rejects a log payload missing required fields", async () => {
        const response = makeResponse();
        const { nodeLabel: _nodeLabel, ...missingLabel } = VALID_LOG_BODY;

        await createExecutionLogController(
            makeLogRequest(INTERNAL_USER, missingLabel),
            response as any,
        );

        expect(response.statusCode).toBe(400);
        expect(dbMocks.createExecutionLog).not.toHaveBeenCalled();
    });

    it("rejects a non-integer or negative log order", async () => {
        for (const order of [-1, 1.5, "2"]) {
            const response = makeResponse();

            await createExecutionLogController(
                makeLogRequest(INTERNAL_USER, { ...VALID_LOG_BODY, order }),
                response as any,
            );

            expect(response.statusCode).toBe(400);
        }
        expect(dbMocks.createExecutionLog).not.toHaveBeenCalled();
    });

    it("rejects a non-object log input", async () => {
        const response = makeResponse();

        await createExecutionLogController(
            makeLogRequest(INTERNAL_USER, { ...VALID_LOG_BODY, input: "not-an-object" }),
            response as any,
        );

        expect(response.statusCode).toBe(400);
        expect(dbMocks.createExecutionLog).not.toHaveBeenCalled();
    });
});
