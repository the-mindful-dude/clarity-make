import { describe, expect, it } from "vitest";
import { createWorkflowRuntimeResolver } from "../src/server.js";
import type { WorkflowRuntimePort } from "../src/client.js";

function provider(providerId: string): WorkflowRuntimePort {
  return {
    providerId,
    capabilities: {
      artifactRegistration: true, instanceProvisioning: true, detachedExecution: true,
      executionInspection: true, resultRetrieval: true, cancellation: true, signals: true, eventStreaming: false
    },
    registerArtifact: async () => ({ ok: false, error: { code: "unused", message: "unused", retryable: false } }),
    provision: async () => ({ ok: false, error: { code: "unused", message: "unused", retryable: false } }),
    start: async () => ({ ok: false, error: { code: "unused", message: "unused", retryable: false } }),
    inspect: async () => ({ ok: false, error: { code: "unused", message: "unused", retryable: false } }),
    retrieveResult: async () => ({ ok: false, error: { code: "unused", message: "unused", retryable: false } }),
    cancel: async () => ({ ok: false, error: { code: "unused", message: "unused", retryable: false } }),
    publishSignal: async () => ({ ok: false, error: { code: "unused", message: "unused", retryable: false } })
  };
}

describe("workflow runtime provider resolver", () => {
  it("resolves only the explicitly selected provider and lists configured providers", () => {
    const xiron = provider("xiron");
    const alternative = provider("alternative");
    const resolver = createWorkflowRuntimeResolver([xiron, alternative]);

    expect(resolver.resolve("xiron")).toEqual({ ok: true, value: xiron });
    expect(resolver.resolve("alternative")).toEqual({ ok: true, value: alternative });
    expect(resolver.list()).toEqual(["alternative", "xiron"]);
  });

  it("fails closed for missing or empty provider selection", () => {
    const resolver = createWorkflowRuntimeResolver([provider("xiron")]);
    expect(resolver.resolve("")).toMatchObject({
      ok: false, error: { code: "WORKFLOW_RUNTIME_PROVIDER_NOT_CONFIGURED", retryable: false }
    });
    expect(resolver.resolve("not-installed")).toMatchObject({
      ok: false, error: { code: "WORKFLOW_RUNTIME_PROVIDER_NOT_CONFIGURED", retryable: false }
    });
  });

  it("rejects ambiguous duplicate provider registrations at composition time", () => {
    expect(() => createWorkflowRuntimeResolver([provider("xiron"), provider("xiron")])).toThrow("registered more than once");
    expect(() => createWorkflowRuntimeResolver([provider(" ")])).toThrow("must not be empty");
  });
});
