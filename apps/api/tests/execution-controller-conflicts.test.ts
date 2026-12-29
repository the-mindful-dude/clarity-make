import { describe, expect, it } from "vitest";
import { executionConflictResponse } from "../src/controllers/execution-conflict-response.js";


describe("execution controller lifecycle conflicts", () => {
    it("maps active deletion to a stable conflict response", () => {
        expect(executionConflictResponse(Object.assign(new Error("execution-1"), { code: "EXECUTION_ACTIVE_DELETION" })))
            .toMatchObject({ status: 409, body: { code: "EXECUTION_ACTIVE" } });
    });

    it("maps competing lifecycle transitions to a stable conflict response", () => {
        expect(executionConflictResponse(Object.assign(new Error("execution-1"), { code: "EXECUTION_STATE_CONFLICT" })))
            .toMatchObject({ status: 409, body: { code: "EXECUTION_STATE_CONFLICT" } });
    });

    it("maps stale reconciliation ownership without exposing it as a server failure", () => {
        expect(executionConflictResponse(Object.assign(new Error("execution-1"), { code: "EXECUTION_LEASE_CONFLICT" })))
            .toMatchObject({ status: 409, body: { code: "EXECUTION_LEASE_LOST" } });
    });

    it("leaves unexpected failures for the normal server-error handler", () => {
        expect(executionConflictResponse(new Error("database unavailable"))).toBeUndefined();
    });
});
