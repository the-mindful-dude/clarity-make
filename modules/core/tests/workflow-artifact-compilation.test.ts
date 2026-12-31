import { describe, expect, it, vi } from "vitest";
import {
  createWorkflowArtifactCompilationApplication,
  createWorkflowArtifactCompilerResolver
} from "../src/server.js";
import type { RuntimeArtifact, WorkflowArtifactCompilerPort } from "../src/client.js";

const canonical: RuntimeArtifact = {
  identity: "orders", revision: "4", format: "clarity-assembly-v1",
  digest: `sha256:${"a".repeat(64)}`, content: { schemaVersion: 1, nodes: [] }
};
const translated: RuntimeArtifact = {
  identity: "orders", revision: "4", format: "xiron-assembly",
  digest: `sha256:${"b".repeat(64)}`, content: { assembly: { steps: [] } }
};

function compiler(overrides: Partial<WorkflowArtifactCompilerPort> = {}): WorkflowArtifactCompilerPort {
  return {
    providerId: "xiron", sourceFormat: "clarity-assembly-v1", targetFormat: "xiron-assembly",
    compile: vi.fn(async () => ({ ok: true as const, value: translated })),
    ...overrides
  };
}

describe("provider-specific workflow artifact compilation", () => {
  it("translates canonical artifacts and preserves canonical provenance separately", async () => {
    const adapter = compiler();
    const app = createWorkflowArtifactCompilationApplication(createWorkflowArtifactCompilerResolver([adapter]));
    await expect(app.compile({ providerId: "xiron", artifact: canonical })).resolves.toEqual({
      ok: true, value: {
        providerId: "xiron", sourceFormat: "clarity-assembly-v1",
        sourceDigest: canonical.digest, artifact: translated
      }
    });
    expect(adapter.compile).toHaveBeenCalledWith(canonical, undefined);
  });

  it("fails closed when no compiler exists for the selected provider", async () => {
    const app = createWorkflowArtifactCompilationApplication(createWorkflowArtifactCompilerResolver([compiler()]));
    await expect(app.compile({ providerId: "other", artifact: canonical })).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_ARTIFACT_COMPILER_NOT_CONFIGURED" }
    });
  });

  it("rejects malformed or non-canonical input before invoking a compiler", async () => {
    const adapter = compiler();
    const app = createWorkflowArtifactCompilationApplication(createWorkflowArtifactCompilerResolver([adapter]));
    await expect(app.compile({ providerId: "xiron", artifact: { ...canonical, digest: "sha256:invalid" } })).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_CANONICAL_ARTIFACT_INVALID" }
    });
    await expect(app.compile({ providerId: "xiron", artifact: { ...canonical, format: "xiron-assembly" } })).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_CANONICAL_ARTIFACT_INVALID" }
    });
    expect(adapter.compile).not.toHaveBeenCalled();
  });

  it("rejects a compiler that changes canonical workflow identity or revision", async () => {
    const adapter = compiler({ compile: vi.fn(async () => ({ ok: true as const, value: { ...translated, revision: "3" } })) });
    const app = createWorkflowArtifactCompilationApplication(createWorkflowArtifactCompilerResolver([adapter]));
    await expect(app.compile({ providerId: "xiron", artifact: canonical })).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_ARTIFACT_IDENTITY_MISMATCH" }
    });
  });

  it("rejects output that does not match the compiler's declared target format", async () => {
    const adapter = compiler({ compile: vi.fn(async () => ({ ok: true as const, value: canonical })) });
    const app = createWorkflowArtifactCompilationApplication(createWorkflowArtifactCompilerResolver([adapter]));
    await expect(app.compile({ providerId: "xiron", artifact: canonical })).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_ARTIFACT_TARGET_FORMAT_INVALID" }
    });
  });

  it("preserves provider compilation errors and cancellation", async () => {
    const failing = compiler({ compile: vi.fn(async () => ({
      ok: false as const, error: { code: "unsupported-node", message: "Unsupported node type", retryable: false }
    })) });
    const app = createWorkflowArtifactCompilationApplication(createWorkflowArtifactCompilerResolver([failing]));
    await expect(app.compile({ providerId: "xiron", artifact: canonical })).resolves.toMatchObject({
      ok: false, error: { code: "unsupported-node" }
    });

    const controller = new AbortController();
    controller.abort();
    await expect(app.compile({ providerId: "xiron", artifact: canonical, signal: controller.signal })).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_ARTIFACT_COMPILATION_ABORTED" }
    });
    expect(failing.compile).toHaveBeenCalledTimes(1);
  });

  it("rejects duplicate compiler registrations and lists providers deterministically", () => {
    expect(() => createWorkflowArtifactCompilerResolver([compiler(), compiler()])).toThrow(/registered more than once/);
    const second = compiler({ providerId: "alpha" });
    expect(createWorkflowArtifactCompilerResolver([compiler(), second]).list()).toEqual(["alpha", "xiron"]);
  });
});
