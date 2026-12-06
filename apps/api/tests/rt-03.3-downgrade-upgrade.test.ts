import { beforeEach, describe, expect, it, vi } from "vitest";
import { workflowSchema, executionSchema, executionLogSchema } from "../../../packages/shared/src/client";
import { schemaVersion } from "../../../packages/shared/src/client";

vi.mock("@neuron/db", () => ({}));

describe("RT-03.3: versioned schema downgrade/upgrade", () => {
    it("proves v1 workflow schema reads older payloads with minimal fields (backward compatible)", () => {
        // An older payload with only required fields should be valid
        const oldPayload = {
            id: "wf-1",
            name: "Old Workflow",
        };

        const result = workflowSchema.safeParse(oldPayload);
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.id).toBe("wf-1");
            expect(result.data.name).toBe("Old Workflow");
            expect(result.data.status).toBe("draft"); // schema default is applied to older payloads
        }
    });

    it("proves v1 workflow schema reads payloads with all v1 fields", () => {
        const fullPayload = {
            id: "wf-2",
            name: "Full Workflow",
            description: "A full workflow",
            isActive: true,
            status: "active",
            runs: 5,
            createdAt: "2024-01-01T00:00:00Z",
            updatedAt: "2024-01-02T00:00:00Z",
            nodes: [],
            edges: [],
        };

        const result = workflowSchema.safeParse(fullPayload);
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.name).toBe("Full Workflow");
            expect(result.data.runs).toBe(5);
        }
    });

    it("proves v1 execution schema reads older payloads with minimal fields", () => {
        const oldPayload = {
            id: "exec-1",
            workflowId: "wf-1",
            userId: "user-1",
            status: "pending",
            startedAt: "2024-01-01T00:00:00Z",
        };

        const result = executionSchema.safeParse(oldPayload);
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.id).toBe("exec-1");
            expect(result.data.status).toBe("pending");
        }
    });

    it("proves v1 execution schema reads payloads with all v1 fields", () => {
        const fullPayload = {
            id: "exec-2",
            workflowId: "wf-1",
            userId: "user-1",
            workflowVersionId: "vv-1",
            status: "running",
            startedAt: "2024-01-01T00:00:00Z",
            finishedAt: "2024-01-02T00:00:00Z",
            result: { output: "done" },
        };

        const result = executionSchema.safeParse(fullPayload);
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.status).toBe("running");
            expect(result.data.result).toEqual({ output: "done" });
        }
    });

    it("proves v1 execution-log schema reads older payloads with minimal fields", () => {
        const oldPayload = {
            id: "log-1",
            executionId: "exec-1",
            workflowId: "wf-1",
            userId: "user-1",
            nodeId: "n1",
            nodeType: "Trigger.Webhook",
            nodeLabel: "Webhook",
            status: "success",
            input: {},
            startedAt: "2024-01-01T00:00:00Z",
        };

        const result = executionLogSchema.safeParse(oldPayload);
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.id).toBe("log-1");
            expect(result.data.status).toBe("success");
        }
    });

    it("proves v1 execution-log schema reads payloads with all v1 fields", () => {
        const fullPayload = {
            id: "log-2",
            executionId: "exec-1",
            workflowId: "wf-1",
            userId: "user-1",
            nodeId: "n1",
            nodeType: "Network.Http",
            nodeLabel: "HTTP Request",
            nodeLabel: "HTTP Request",
            status: "error",
            input: { url: "https://example.com" },
            output: { response: "200 OK" },
            error: "timeout",
            startedAt: "2024-01-01T00:00:00Z",
            finishedAt: "2024-01-02T00:00:00Z",
            durationMs: 1500,
            order: 1,
            createdAt: "2024-01-03T00:00:00Z",
        };

        const result = executionLogSchema.safeParse(fullPayload);
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.status).toBe("error");
            expect(result.data.durationMs).toBe(1500);
        }
    });

    it("structured error when payload violates schema contract", () => {
        const invalidPayload = {
            id: "wf-bad",
            name: "",
            // name is min(1), so this should fail validation
        };

        const result = workflowSchema.safeParse(invalidPayload);
        expect(result.success).toBe(false);
        if (!result.success) {
            // Structured Zod error - not a generic error
            expect(result.error).toBeDefined();
            // Error should have issues array (Zod structure)
            expect(Array.isArray(result.error.issues)).toBe(true);
            // Should have at least one issue about the name field
            expect(result.error.issues.length).toBeGreaterThan(0);
        }
    });

    it("schema version is exported and valid", () => {
        expect(schemaVersion).toBe("1.0.0");
    });
});