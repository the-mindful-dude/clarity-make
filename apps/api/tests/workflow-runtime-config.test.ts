import { describe, expect, it } from "vitest";
import { createConfiguredWorkflowRuntimeResolver } from "../src/runtime/workflow-runtime.js";

describe("configured workflow runtime resolver", () => {
    it("does not select a provider when no provider is explicitly configured", () => {
        const resolver = createConfiguredWorkflowRuntimeResolver({});
        expect(resolver.list()).toEqual([]);
        expect(resolver.resolve("xiron").ok).toBe(false);
    });

    it("fails closed when the selected provider configuration is incomplete", () => {
        const resolver = createConfiguredWorkflowRuntimeResolver({
            WORKFLOW_RUNTIME_PROVIDER_ID: "xiron",
            XIRON_RUNTIME_BASE_URL: "https://runtime.example.test",
        });
        expect(resolver.list()).toEqual([]);
        expect(resolver.resolve("xiron").ok).toBe(false);
    });

    it("registers only the explicitly selected and fully configured Xiron provider", () => {
        const resolver = createConfiguredWorkflowRuntimeResolver({
            WORKFLOW_RUNTIME_PROVIDER_ID: "xiron",
            XIRON_RUNTIME_BASE_URL: "https://runtime.example.test",
            XIRON_RUNTIME_TOKEN: "test-token",
        });
        expect(resolver.list()).toEqual(["xiron"]);
        expect(resolver.resolve("xiron").ok).toBe(true);
        expect(resolver.resolve("other-provider").ok).toBe(false);
    });
});
