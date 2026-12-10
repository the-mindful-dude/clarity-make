import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
    deleteExecutionLogsController,
    updateExecutionLogController,
} from "../src/controllers/execution.logs.controller";
import {
    deleteExecutionLogsByExecutionId as repositoryDeleteExecutionLogsByExecutionId,
    updateExecutionLog as repositoryUpdateExecutionLog,
} from "../../../packages/db/src/repository/execution.logs.repository";

const OWNER_ID = "owner-1";
// execution_logs has a user_id column but no workspace column: a caller from
// another workspace is represented by a different authenticated user id.
const ATTACKER_ID = "user-from-other-workspace";
const LOG_ID = "log-1";
const EXECUTION_ID = "execution-1";

// D-18: the internal runtime acts as the authenticated log owner. Role claims
// come only from the authenticated user; headers and body are client-controlled.
const INTERNAL_USER = {
    id: OWNER_ID,
    role: "internal_runtime",
    app_metadata: { role: "internal_runtime" },
};
const APP_METADATA_INTERNAL_USER = {
    id: OWNER_ID,
    role: "authenticated",
    app_metadata: { role: "internal_runtime" },
};
const EXTERNAL_OWNER = {
    id: OWNER_ID,
    role: "authenticated",
    app_metadata: { role: "authenticated" },
};
const INTERNAL_ATTACKER = {
    id: ATTACKER_ID,
    role: "internal_runtime",
    app_metadata: { role: "internal_runtime" },
};

type OwnedLog = {
    id: string;
    executionId: string;
    userId: string;
    status: string;
};

type RecordedCall = { kind: string; where?: unknown; returning?: unknown };

// Captures the predicates built by the real repository at the drizzle layer so
// the tests prove owner scoping reaches SQL, not only the controller boundary.
const clientHarness = vi.hoisted(() => {
    const calls: RecordedCall[] = [];

    function builder(kind: string, result: unknown) {
        const call: RecordedCall = { kind };
        calls.push(call);
        const chain: any = {
            from() {
                return chain;
            },
            where(predicate: unknown) {
                call.where = predicate;
                return chain;
            },
            returning(shape?: unknown) {
                call.returning = shape;
                return chain;
            },
            orderBy() {
                return chain;
            },
            values() {
                return chain;
            },
            set() {
                return chain;
            },
            then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
                return Promise.resolve(result).then(resolve, reject);
            },
        };
        return chain;
    }

    return {
        calls,
        db: {
            select: () => builder("select", []),
            insert: () => builder("insert", undefined),
            update: () => builder("update", []),
            delete: () => builder("delete", []),
        },
    };
});

vi.mock("../../../packages/db/src/client.js", () => ({ db: clientHarness.db }));

const dbMocks = vi.hoisted(() => ({
    createExecutionLog: vi.fn(),
    updateExecutionLog: vi.fn(),
    getExecutionLogsByExecutionId: vi.fn(),
    deleteExecutionLogsByExecutionId: vi.fn(),
    getWorkflowsByUser: vi.fn(async () => []),
    getWorkspacesByUser: vi.fn(async () => []),
    createWorkflow: vi.fn(),
    addNodeToWorkflow: vi.fn(),
    getWorkflowGraph: vi.fn(),
    getGlobalVariables: vi.fn(),
    duplicateWorkflow: vi.fn(),
    deleteWorkflow: vi.fn(),
    updateWorkflowMetadata: vi.fn(),
    createWorkflowFromTemplate: vi.fn(),
    createWorkspace: vi.fn(),
    updateWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
    moveWorkflowToWorkspace: vi.fn(),
}));

// The fake repository models both contract states: an omitted userId is the
// vulnerable id-only update; a supplied userId is owner-scoped. The delete fake
// returns the deleted row ids so a controller can detect a zero-row no-op.
const store = vi.hoisted(() => ({
    logs: [] as Array<{
        id: string;
        executionId: string;
        userId: string;
        status: string;
    }>,
}));

vi.mock("@repo/db", () => dbMocks);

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

function ownerLog(): OwnedLog {
    return {
        id: LOG_ID,
        executionId: EXECUTION_ID,
        userId: OWNER_ID,
        status: "running",
    };
}

const VALID_UPDATE_BODY = {
    status: "success",
    output: { ok: true },
    error: null,
    durationMs: 12,
};

function makeUpdateRequest(
    user: unknown,
    logId: string,
    body: Record<string, unknown> = VALID_UPDATE_BODY,
) {
    return {
        user,
        params: { logId },
        headers: { "x-neuron-role": "internal_runtime" },
        body,
    } as unknown as Parameters<typeof updateExecutionLogController>[0];
}

function makeDeleteRequest(userId: string, executionId: string) {
    return {
        user: { id: userId },
        params: { executionId },
        body: {},
    } as unknown as Parameters<typeof deleteExecutionLogsController>[0];
}

function renderedWhere(call: RecordedCall | undefined) {
    expect(call?.where, "repository did not build a where predicate").toBeDefined();
    return new PgDialect().sqlToQuery(call!.where as SQL);
}

beforeEach(() => {
    vi.clearAllMocks();
    clientHarness.calls.length = 0;
    store.logs.splice(0, store.logs.length, ownerLog());

    dbMocks.updateExecutionLog.mockImplementation(
        async (id: string, data: Record<string, unknown>, userId?: string) => {
            const index = store.logs.findIndex(
                (entry) => entry.id === id && (userId === undefined || entry.userId === userId),
            );
            if (index === -1) return undefined;
            const updated = { ...store.logs[index]!, ...data };
            store.logs[index] = updated;
            return updated;
        },
    );
    dbMocks.deleteExecutionLogsByExecutionId.mockImplementation(
        async (userId: string, executionId: string) => {
            const removed = store.logs.filter(
                (entry) => entry.executionId === executionId && entry.userId === userId,
            );
            for (const entry of removed) {
                store.logs.splice(store.logs.indexOf(entry), 1);
            }
            return removed.map(({ id }) => ({ id }));
        },
    );
});

describe("execution log repository owner scoping", () => {
    it("scopes updateExecutionLog to the authenticated userId", async () => {
        await repositoryUpdateExecutionLog(LOG_ID, { status: "success" }, ATTACKER_ID);

        const query = renderedWhere(clientHarness.calls.at(-1));
        expect(query.sql).toContain('"user_id"');
        expect(query.params).toContain(LOG_ID);
        expect(query.params).toContain(ATTACKER_ID);
    });

    it("scopes deleteExecutionLogsByExecutionId to the authenticated userId", async () => {
        await repositoryDeleteExecutionLogsByExecutionId(ATTACKER_ID, EXECUTION_ID);

        const query = renderedWhere(clientHarness.calls.at(-1));
        expect(query.sql).toContain('"user_id"');
        expect(query.params).toContain(EXECUTION_ID);
        expect(query.params).toContain(ATTACKER_ID);
    });

    it("returns deleted ids from the delete query so a no-op can be reported as 404", async () => {
        await repositoryDeleteExecutionLogsByExecutionId(ATTACKER_ID, EXECUTION_ID);

        expect(clientHarness.calls.at(-1)?.returning).toBeDefined();
    });
});

describe("execution log PATCH internal-runtime gate and strict validation", () => {
    it("returns 404 for a cross-user/cross-workspace PATCH from an internal caller and leaves the owner's row unchanged", async () => {
        const response = makeResponse();

        await updateExecutionLogController(makeUpdateRequest(INTERNAL_ATTACKER, LOG_ID), response);

        expect(dbMocks.updateExecutionLog).toHaveBeenCalledWith(
            LOG_ID,
            expect.any(Object),
            ATTACKER_ID,
        );
        expect(response.statusCode).toBe(404);
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("keeps the internal_runtime PATCH success status and response shape", async () => {
        const response = makeResponse();

        await updateExecutionLogController(makeUpdateRequest(INTERNAL_USER, LOG_ID), response);

        expect(dbMocks.updateExecutionLog).toHaveBeenCalledWith(
            LOG_ID,
            expect.any(Object),
            OWNER_ID,
        );
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({
            id: LOG_ID,
            executionId: EXECUTION_ID,
            userId: OWNER_ID,
            status: "success",
            output: { ok: true },
            error: null,
            finishedAt: expect.any(Date),
            durationMs: 12,
        });
    });

    it("accepts the internal role from the authenticated user's app_metadata claim", async () => {
        const response = makeResponse();

        await updateExecutionLogController(
            makeUpdateRequest(APP_METADATA_INTERNAL_USER, LOG_ID),
            response,
        );

        expect(response.statusCode).toBe(200);
        expect(dbMocks.updateExecutionLog).toHaveBeenCalledTimes(1);
    });

    it("rejects an external authenticated PATCH claiming the internal role in headers and body without mutating the row", async () => {
        const response = makeResponse();

        await updateExecutionLogController(
            makeUpdateRequest(EXTERNAL_OWNER, LOG_ID, {
                ...VALID_UPDATE_BODY,
                role: "internal_runtime",
                app_metadata: { role: "internal_runtime" },
            }),
            response,
        );

        expect(response.statusCode).toBe(403);
        expect(dbMocks.updateExecutionLog).not.toHaveBeenCalled();
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("rejects an unauthenticated PATCH before touching the repository", async () => {
        const response = makeResponse();

        await updateExecutionLogController(makeUpdateRequest(undefined, LOG_ID), response);

        expect(response.statusCode).toBe(401);
        expect(dbMocks.updateExecutionLog).not.toHaveBeenCalled();
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("rejects a status outside the execution-log enum before touching the repository", async () => {
        for (const status of ["bogus", "failed"]) {
            const response = makeResponse();

            await updateExecutionLogController(
                makeUpdateRequest(INTERNAL_USER, LOG_ID, { ...VALID_UPDATE_BODY, status }),
                response,
            );

            expect(response.statusCode).toBe(400);
        }
        expect(dbMocks.updateExecutionLog).not.toHaveBeenCalled();
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("rejects an invalid finishedAt timestamp before touching the repository", async () => {
        const response = makeResponse();

        await updateExecutionLogController(
            makeUpdateRequest(INTERNAL_USER, LOG_ID, {
                ...VALID_UPDATE_BODY,
                finishedAt: "not-a-date",
            }),
            response,
        );

        expect(response.statusCode).toBe(400);
        expect(dbMocks.updateExecutionLog).not.toHaveBeenCalled();
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("rejects a negative, non-integer or overflowing durationMs before touching the repository", async () => {
        for (const durationMs of [-1, 1.5, "12", 2_147_483_648]) {
            const response = makeResponse();

            await updateExecutionLogController(
                makeUpdateRequest(INTERNAL_USER, LOG_ID, { ...VALID_UPDATE_BODY, durationMs }),
                response,
            );

            expect(response.statusCode).toBe(400);
        }
        expect(dbMocks.updateExecutionLog).not.toHaveBeenCalled();
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("rejects non-JSON output and result payloads before touching the repository", async () => {
        for (const field of ["output", "result"]) {
            const response = makeResponse();
            const circular: Record<string, unknown> = {};
            circular.self = circular;

            await updateExecutionLogController(
                makeUpdateRequest(INTERNAL_USER, LOG_ID, {
                    ...VALID_UPDATE_BODY,
                    [field]: circular,
                }),
                response,
            );

            expect(response.statusCode).toBe(400);
        }
        expect(dbMocks.updateExecutionLog).not.toHaveBeenCalled();
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("preserves an explicit null output when a result field is also supplied", async () => {
        const response = makeResponse();
        const { status, error, durationMs } = VALID_UPDATE_BODY;

        await updateExecutionLogController(
            makeUpdateRequest(INTERNAL_USER, LOG_ID, {
                status,
                error,
                durationMs,
                output: null,
                result: { mustNotReplaceNull: true },
            }),
            response,
        );

        expect(dbMocks.updateExecutionLog).toHaveBeenCalledWith(
            LOG_ID,
            expect.objectContaining({ output: null }),
            OWNER_ID,
        );
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({
            id: LOG_ID,
            executionId: EXECUTION_ID,
            userId: OWNER_ID,
            status: "success",
            output: null,
            error: null,
            finishedAt: expect.any(Date),
            durationMs: 12,
        });
    });

    it("persists a valid result into output when output is omitted", async () => {
        const response = makeResponse();
        const { status, error, durationMs } = VALID_UPDATE_BODY;
        const result = { fromResult: true };

        await updateExecutionLogController(
            makeUpdateRequest(INTERNAL_USER, LOG_ID, { status, error, durationMs, result }),
            response,
        );

        expect(dbMocks.updateExecutionLog).toHaveBeenCalledWith(
            LOG_ID,
            expect.objectContaining({ output: result }),
            OWNER_ID,
        );
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({
            id: LOG_ID,
            executionId: EXECUTION_ID,
            userId: OWNER_ID,
            status: "success",
            output: result,
            error: null,
            finishedAt: expect.any(Date),
            durationMs: 12,
        });
    });

    it("keeps a valid finishedAt and zero durationMs in the unchanged 200 response shape", async () => {
        const response = makeResponse();
        const finishedAt = "2026-11-29T12:00:00.000Z";

        await updateExecutionLogController(
            makeUpdateRequest(INTERNAL_USER, LOG_ID, {
                ...VALID_UPDATE_BODY,
                finishedAt,
                durationMs: 0,
            }),
            response,
        );

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({
            id: LOG_ID,
            executionId: EXECUTION_ID,
            userId: OWNER_ID,
            status: "success",
            output: { ok: true },
            error: null,
            finishedAt: new Date(finishedAt),
            durationMs: 0,
        });
    });
});

describe("execution log DELETE owner scoping", () => {
    it("returns 404 for a cross-user/cross-workspace DELETE and leaves the owner's row unchanged", async () => {
        const response = makeResponse();

        await deleteExecutionLogsController(makeDeleteRequest(ATTACKER_ID, EXECUTION_ID), response);

        expect(dbMocks.deleteExecutionLogsByExecutionId).toHaveBeenCalledWith(
            ATTACKER_ID,
            EXECUTION_ID,
        );
        expect(response.statusCode).toBe(404);
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("keeps the owner DELETE success status and response shape", async () => {
        const response = makeResponse();

        await deleteExecutionLogsController(makeDeleteRequest(OWNER_ID, EXECUTION_ID), response);

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ message: "Execution logs deleted" });
        expect(store.logs).toEqual([]);
    });
});
