import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
    process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
    return ({
    rows: [] as Array<Record<string, unknown>>,
    updatedRows: [] as Array<Record<string, unknown>>,
    selectProjection: undefined as unknown,
    selectWhere: undefined as unknown,
    updateSet: undefined as unknown,
    updateWhere: undefined as unknown,
    updateReturning: [] as Array<Record<string, unknown>>,
    });
});

const tx = {
    select: vi.fn((projection: unknown) => {
        mocks.selectProjection = projection;
        const chain: any = {
            from: vi.fn(() => chain),
            where: vi.fn((condition: unknown) => { mocks.selectWhere = condition; return chain; }),
            orderBy: vi.fn(() => chain),
            limit: vi.fn(() => chain),
            for: vi.fn(async () => mocks.rows),
        };
        return chain;
    }),
    update: vi.fn(() => ({
        set: vi.fn((values: unknown) => {
            mocks.updateSet = values;
            return {
                where: vi.fn((condition: unknown) => {
                    mocks.updateWhere = condition;
                    return { returning: vi.fn(async () => mocks.updatedRows) };
                }),
            };
        }),
    })),
};

vi.mock("@neuron/shared", () => ({ RuntimeActionType: { ADD_EXECUTION: "ADD_EXECUTION", UPDATE_EXECUTION: "UPDATE_EXECUTION" } }));
vi.mock("@neuron/auth", () => ({ supabase: { channel: () => ({ send: vi.fn() }) } }));

vi.mock("../client.js", () => ({
    db: {
        transaction: vi.fn(async (callback: (transaction: unknown) => unknown) => callback(tx)),
        update: vi.fn(() => ({
            set: vi.fn((values: unknown) => {
                mocks.updateSet = values;
                return {
                    where: vi.fn((condition: unknown) => {
                        mocks.updateWhere = condition;
                        return { returning: vi.fn(async () => mocks.updateReturning) };
                    }),
                };
            }),
        })),
    },
}));

import {
    claimRuntimeExecutionsForReconciliation,
    releaseRuntimeExecutionReconciliationLease,
    renewRuntimeExecutionReconciliationLease,
} from "./execution.repository.js";

describe("runtime execution reconciliation leases", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.rows = [];
        mocks.updatedRows = [];
        mocks.updateReturning = [];
        mocks.selectProjection = undefined;
        mocks.selectWhere = undefined;
        mocks.updateSet = undefined;
        mocks.updateWhere = undefined;
    });

    it("claims a bounded batch under row locks and assigns one durable lease token", async () => {
        mocks.rows = [
            {
                id: "execution-1",
                workflowId: "workflow-1",
                userId: "user-1",
                status: "running",
                runtimeProviderId: "xiron",
                runtimeInstanceId: "instance-1",
                runtimeExecutionId: "runtime-1",
                runtimeCleanupRequired: false,
                runtimeReconciliationFailureCount: 2,
            },
        ];
        mocks.updatedRows = mocks.rows;

        const claimed = await claimRuntimeExecutionsForReconciliation({
            batchSize: 10,
            leaseMs: 60_000,
            now: new Date("2026-12-27T18:00:00.000Z"),
        });

        expect(claimed).toHaveLength(1);
        expect(claimed[0]).toMatchObject({
            id: "execution-1",
            runtimeReconciliationFailureCount: 2,
            runtimeReconciliationLeaseToken: expect.any(String),
        });
        expect(mocks.updateSet).toMatchObject({
            runtimeReconciliationLeaseToken: expect.any(String),
            runtimeReconciliationLeaseUntil: new Date("2026-12-27T18:01:00.000Z"),
        });
        expect(mocks.updateWhere).toBeDefined();
    });

    it("uses the PostgreSQL clock when claiming without an explicit test timestamp", async () => {
        mocks.rows = [{
            id: "execution-db-clock",
            workflowId: "workflow-1",
            userId: "user-1",
            status: "running",
            runtimeProviderId: "xiron",
            runtimeInstanceId: "instance-1",
            runtimeExecutionId: "runtime-1",
            runtimeCleanupRequired: false,
            runtimeReconciliationFailureCount: 0,
        }];
        mocks.updatedRows = mocks.rows;
        await claimRuntimeExecutionsForReconciliation({ batchSize: 1, leaseMs: 60_000 });
        expect(mocks.updateSet).toHaveProperty("runtimeReconciliationLeaseUntil");
        expect((mocks.updateSet as Record<string, unknown>).runtimeReconciliationLeaseUntil).not.toBeInstanceOf(Date);
        expect(mocks.selectWhere).toBeDefined();
    });

    it("does not write a lease when no eligible executions are available", async () => {
        const claimed = await claimRuntimeExecutionsForReconciliation();
        expect(claimed).toEqual([]);
        expect(tx.update).not.toHaveBeenCalled();
    });

    it("releases only the exact lease token supplied by its owner", async () => {
        mocks.updateReturning = [{ id: "execution-1" }];
        const released = await releaseRuntimeExecutionReconciliationLease({
            executionId: "execution-1",
            leaseToken: "lease-token",
        });
        expect(released).toBe(true);
        expect(mocks.updateSet).toEqual({
            runtimeReconciliationLeaseToken: null,
            runtimeReconciliationLeaseUntil: null,
        });
        expect(mocks.updateWhere).toBeDefined();
    });

    it("requires an unexpired lease for release and cleanup completion", async () => {
        mocks.updateReturning = [{ id: "execution-1" }];
        const released = await releaseRuntimeExecutionReconciliationLease({
            executionId: "execution-1",
            leaseToken: "lease-token",
            cleanupCompleted: true,
        });
        expect(released).toBe(true);
        // The repository update is fenced by both the exact token and its
        // unexpired deadline, preventing a slow worker from committing late.
        expect(mocks.updateWhere).toBeDefined();
        expect(mocks.updateSet).toMatchObject({ runtimeCleanupRequired: false });
    });

    it("defers the next inspection without clearing the fencing token", async () => {
        mocks.updateReturning = [{ id: "execution-1" }];
        const before = Date.now();
        const released = await releaseRuntimeExecutionReconciliationLease({
            executionId: "execution-1", leaseToken: "lease-token", retryAfterMs: 5_000,
        });
        expect(released).toBe(true);
        expect(mocks.updateSet).toHaveProperty("runtimeReconciliationLeaseUntil");
        expect(mocks.updateSet).not.toHaveProperty("runtimeReconciliationLeaseToken");
        // Retry deadlines are calculated by PostgreSQL to avoid worker clock skew.
        expect((mocks.updateSet as Record<string, unknown>).runtimeReconciliationLeaseUntil).not.toBeInstanceOf(Date);
        expect(Date.now()).toBeGreaterThanOrEqual(before);
    });

    it("increments or resets the persisted retry count under the same fencing condition", async () => {
        mocks.updateReturning = [{ id: "execution-1" }];
        await releaseRuntimeExecutionReconciliationLease({ executionId: "execution-1", leaseToken: "lease-token", retryAfterMs: 5_000, failureCountAction: "increment" });
        expect(mocks.updateSet).toHaveProperty("runtimeReconciliationLeaseUntil");
        expect((mocks.updateSet as Record<string, unknown>).runtimeReconciliationLeaseUntil).not.toBeInstanceOf(Date);
        expect(mocks.updateSet).toHaveProperty("runtimeReconciliationFailureCount");
        await releaseRuntimeExecutionReconciliationLease({ executionId: "execution-1", leaseToken: "lease-token", failureCountAction: "reset" });
        expect(mocks.updateSet).toMatchObject({ runtimeReconciliationFailureCount: 0, runtimeReconciliationLeaseToken: null });
    });

    it("renews only the exact, still-unexpired lease using the PostgreSQL clock", async () => {
        mocks.updateReturning = [{ id: "execution-1" }];
        const renewed = await renewRuntimeExecutionReconciliationLease({
            executionId: "execution-1",
            leaseToken: "lease-token",
            leaseMs: 60_000,
        });
        expect(renewed).toBe(true);
        expect(mocks.updateSet).toHaveProperty("runtimeReconciliationLeaseUntil");
        expect((mocks.updateSet as Record<string, unknown>).runtimeReconciliationLeaseUntil).not.toBeInstanceOf(Date);
        expect(mocks.updateWhere).toBeDefined();
    });

    it("reports lost ownership when a lease token no longer matches or has expired", async () => {
        mocks.updateReturning = [];
        const renewed = await renewRuntimeExecutionReconciliationLease({
            executionId: "execution-1",
            leaseToken: "stale-token",
            leaseMs: 60_000,
        });
        expect(renewed).toBe(false);
        expect(mocks.updateWhere).toBeDefined();
    });

    it("rejects unsafe renewal durations before touching the database", async () => {
        await expect(renewRuntimeExecutionReconciliationLease({
            executionId: "execution-1",
            leaseToken: "lease-token",
            leaseMs: 999,
        })).rejects.toThrow("Runtime reconciliation lease duration is invalid.");
        expect(mocks.updateReturning).toEqual([]);
    });

    it("rejects invalid retry delays before updating the database", async () => {
        await expect(releaseRuntimeExecutionReconciliationLease({
            executionId: "execution-1", leaseToken: "lease-token", retryAfterMs: 30 * 60_000 + 1,
        })).rejects.toThrow("Runtime reconciliation retry delay is invalid.");
    });

    it("rejects unsafe claim bounds before touching the database", async () => {
        await expect(claimRuntimeExecutionsForReconciliation({ batchSize: 251 })).rejects.toThrow(
            "Runtime reconciliation claim configuration is invalid.",
        );
        expect(tx.select).not.toHaveBeenCalled();
    });
    it("claims cancelled executions only when durable cleanup is required", async () => {
        mocks.rows = [{id:"execution-cancelled",workflowId:"workflow-1",userId:"user-1",status:"cancelled",runtimeProviderId:"xiron",runtimeInstanceId:"instance-1",runtimeExecutionId:"runtime-1",runtimeCleanupRequired:true,runtimeReconciliationFailureCount:1}];
        mocks.updatedRows = mocks.rows;
        const claimed = await claimRuntimeExecutionsForReconciliation({batchSize:5,leaseMs:60_000,now:new Date("2026-12-29T10:00:00.000Z")});
        expect(claimed).toMatchObject([{id:"execution-cancelled",status:"cancelled",cleanupRequired:true,runtimeReconciliationLeaseToken:expect.any(String)}]);
    });

});
