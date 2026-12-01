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
        expect(res¶»§q«^