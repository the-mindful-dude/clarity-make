import {describe, expect, it} from "vitest";
import {graphNodeSchema} from "./graphNode";

function nodeConfig(compensationNodeId?: string) {
    return {
        input: null,
        output: null,
        executionConfig: {
            retry: {enabled: false, maxAttempts: 1, delayMs: 1, strategy: "fixed" as const},
            timeout: {enabled: true, durationMs: 1000},
            ...(compensationNodeId ? {compensationNodeId} : {}),
            errorHandling: {continueOnError: false},
            async: {enabled: false, detach: false},
            cache: {enabled: false, ttlMs: 1000},
            rateLimit: {enabled: false, maxPerSecond: 1},
            concurrency: {limit: 1},
            logging: {enabled: false}
        }
    };
}

describe("graphNodeSchema compensation contract", () => {
    it("accepts a node with an optional compensation handler reference", () => {
        const result = graphNodeSchema.safeParse({
            id: "create-resource",
            type: "Integration.Service",
            config: nodeConfig("undo-resource"),
            position: {x: 0, y: 0}
        });
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.config?.executionConfig.compensationNodeId).toBe("undo-resource");
        }
    });

    it("continues to accept legacy v1 nodes without compensation configuration", () => {
        const result = graphNodeSchema.safeParse({
            id: "legacy-node",
            type: "Utility.Debug",
            config: nodeConfig(),
            position: {x: 0, y: 0}
        });
        expect(result.success).toBe(true);
    });
});
