import { describe, expect, it } from "vitest";
import { ExecutionActiveDeletionError, ExecutionLeaseConflictError, ExecutionStateConflictError } from "@neuron/db";
import { executionConflictResponse } from "../src/controllers/execution.controller.js";

describe("execution controller lifecycle conflicts", () => {
    it("maps active deletion to a stable conflict response", () => {
        expect(executionConflictResponse(new ExecutionActiveDeletionError("execution-1")))
            .toMatchObject({ status: 409, body: { code: "EXECUTION_ACTIVE" } });
    });

    it("maps competing lifecycle transitions to a stable conflict response", () => {
        expect(executionConflictResponse(new ExecutionStateConflictError("execution-1", "success", "cancelled")))
            .toMatchObject({ status: 409, body: { code: "EXECUTION_STATE_CONFLICT" } });
    });

    it("maps stale reconciliation ownership without exposing it as a server failure", () => {
        expect(executionConflictResponse(new ExecutionLeaseConflictError("execution-1")))
            .toMatchObject({ status: 409, body: { code: "EXECUTION_LEASE_LOST" } });
    });

    it("leaves unexpected failures for the normal server-error handler", () => {
        expect(executionConflictResponse(new Error("database unavailable"))).toBeUndefined();
    });
});
