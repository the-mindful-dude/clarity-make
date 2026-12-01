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
¶»§q«^