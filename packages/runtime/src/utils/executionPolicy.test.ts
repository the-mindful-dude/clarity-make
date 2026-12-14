import { describe, it, expect } from "vitest";
import { normalizeExecutionPolicy } from "./executionPolicy";
import { NormalizedExecutionPolicy } from "@neuron/shared";
import { BaseNode, BaseNodeConfig } from "@neuron/shared";

describe("normalizeExecutionPolicy", () => {
    const defaultConfig: BaseNode = {
        id: "test-node",
        type: "Trigger.Webhook",
        config: {
            meta: { label: "Test Node" },
            input: undefined,
            output: undefined,
            outputSchema: "",
            executionConfig: {},
        },
        position: { x: 0, y: 0 },
    };

    it("defaults all fields when no config provided", () => {
        const result = normalizeExecutionPolicy(undefined);
        expect(result).toEqual({
            retryEnabled: false,
            retryAttempts: 1,
            retryDelayMs: 0,
            retryStrategy: "fixed",
            timeoutEnabled: false,
            timeoutMs: undefined,
            runAsynchronously: false,
            continueOnError: false,
            fallbackNodeId: undefined,
            cacheEnabled: false,
            cacheTtlMs: 300000,
            cacheKey: undefined,
            rateLimitEnabled: false,
            rateLimitMaxPerSecond: 10,
            concurrencyLimit: 1,
            asyncDetach: false,
            loggingEnabled: false,
            loggingLevel: "minimal",
        } as NormalizedExecutionPolicy);
    });

    it("normalizes retry fields", () => {
        const config = {
            id: "test-node",
            type: "Trigger.Webhook",
            meta: {
                label: "Test Node",
            },
            config: {
                input: undefined,
                output: undefined,
                outputSchema: "",
                executionConfig: {
                    retry: {
                        enabled: true,
                        maxAttempts: 5,
                        delayMs: 1000,
                        strategy: "exponential",
                    },
                },
            },
            position: { x: 0, y: 0 },
        } as BaseNodeConfig;

        const result = normalizeExecutionPolicy(config);
        expect(result.retryEnabled).toBe(true);
        expect(result.retryAttempts).toBe(5);
        expect(result.retryDelayMs).toBe(1000);
        expect(result.retryStrategy).toBe("exponential");
    });

    it("normalizes timeout fields", () => {
        const config = {
            id: "test-node",
            type: "Trigger.Webhook",
            meta: {
                label: "Test Node",
            },
            config: {
                input: undefined,
                output: undefined,
                outputSchema: "",
                executionConfig: {
                    timeout: {
                        enabled: true,
                        durationMs: 5000,
                    },
                },
            },
            position: { x: 0, y: 0 },
        } as BaseNodeConfig;

        const result = normalizeExecutionPolicy(config);
        expect(result.timeoutEnabled).toBe(true);
        expect(result.timeoutMs).toBe(5000);
    });

    it("normalizes async and detach fields", () => {
        const config = {
            id: "test-node",
            type: "Trigger.Webhook",
            meta: {
                label: "Test Node",
            },
            config: {
                input: undefined,
                output: undefined,
                outputSchema: "",
                executionConfig: {
                    async: {
                        enabled: true,
                        detach: true,
                    },
                },
            },
            position: { x: 0, y: 0 },
        } as BaseNodeConfig;

        const result = normalizeExecutionPolicy(config);
        expect(result.runAsynchronously).toBe(true);
        expect(result.asyncDetach).toBe(true);
    });

    it("normalizes error handling fields", () => {
        const config = {
            id: "test-node",
            type: "Trigger.Webhook",
            meta: {
                label: "Test Node",
            },
            config: {
                input: undefined,
                output: undefined,
                outputSchema: "",
                executionConfig: {
                    errorHandling: {
                        continueOnError: true,
                        fallbackNodeId: "fallback-node",
                    },
                },
            },
            position: { x: 0, y: 0 },
        } as BaseNodeConfig;

        const result = normalizeExecutionPolicy(config);
        expect(result.continueOnError).toBe(true);
        expect(result.fallbackNodeId).toBe("fallback-node");
    });

    it("normalizes cache fields", () => {
        const config = {
            id: "test-node",
            type: "Trigger.Webhook",
            meta: {
                label: "Test Node",
            },
            config: {
                input: undefined,
                output: undefined,
                outputSchema: "",
                executionConfig: {
                    cache: {
                        enabled: true,
                        ttlMs: 60000,
                        key: "custom-cache-key",
                    },
                },
            },
            position: { x: 0, y: 0 },
        } as BaseNodeConfig;

        const result = normalizeExecutionPolicy(config);
        expect(result.cacheEnabled).toBe(true);
        expect(result.cacheTtlMs).toBe(60000);
        expect(result.cacheKey).toBe("custom-cache-key");
    });

    it("normalizes rateLimit fields", () => {
        const config = {
            id: "test-node",
            type: "Trigger.Webhook",
            meta: {
                label: "Test Node",
            },
            config: {
                input: undefined,
                output: undefined,
                outputSchema: "",
                executionConfig: {
                    rateLimit: {
                        enabled: true,
                        maxPerSecond: 5,
                    },
                },
            },
            position: { x: 0, y: 0 },
        } as BaseNodeConfig;

        const result = normalizeExecutionPolicy(config);
        expect(result.rateLimitEnabled).toBe(true);
        expect(result.rateLimitMaxPerSecond).toBe(5);
    });

    it("normalizes concurrency fields", () => {
        const config = {
            id: "test-node",
            type: "Trigger.Webhook",
            meta: {
                label: "Test Node",
            },
            config: {
                input: undefined,
                output: undefined,
                outputSchema: "",
                executionConfig: {
                    concurrency: {
                        limit: 4,
                    },
                },
            },
            position: { x: 0, y: 0 },
        } as BaseNodeConfig;

        const result = normalizeExecutionPolicy(config);
        expect(result.concurrencyLimit).toBe(4);
    });

    it("normalizes logging fields", () => {
        const config = {
            id: "test-node",
            type: "Trigger.Webhook",
            meta: {
                label: "Test Node",
            },
            config: {
                input: undefined,
                output: undefined,
                outputSchema: "",
                executionConfig: {
                    logging: {
                        enabled: true,
                        level: "verbose",
                    },
                },
            },
            position: { x: 0, y: 0 },
        } as BaseNodeConfig;

        const result = normalizeExecutionPolicy(config);
        expect(result.loggingEnabled).toBe(true);
        expect(result.loggingLevel).toBe("verbose");
    });

    it("works with partial config (missing nested fields)", () => {
        const config = {
            id: "test-node",
            type: "Trigger.Webhook",
            meta: {
                label: "Test Node",
            },
            config: {
                input: undefined,
                output: undefined,
                outputSchema: "",
                executionConfig: {},
            },
            position: { x: 0, y: 0 },
        } as BaseNodeConfig;

        const result = normalizeExecutionPolicy(config);
        // All fields should have sensible defaults
        expect(result.cacheEnabled).toBe(false);
        expect(result.cacheTtlMs).toBe(300000);
        expect(result.rateLimitEnabled).toBe(false);
        expect(result.rateLimitMaxPerSecond).toBe(10);
        expect(result.concurrencyLimit).toBe(1);
        expect(result.asyncDetach).toBe(false);
        expect(result.loggingEnabled).toBe(false);
        expect(result.loggingLevel).toBe("minimal");
    });
});