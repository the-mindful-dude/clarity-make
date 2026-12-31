import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createWorkflowArtifactCompilerResolver,
  createWorkflowRuntimeResolver
} from "@repo/application/api";
import type {
  RuntimeArtifact,
  WorkflowArtifactCompilerPort,
  WorkflowRuntimePort
} from "@repo/application/api";

const mocks = vi.hoisted(() => ({
  compileCanonical: vi.fn(),
  persistMapping: vi.fn(),
  getRuntimeArtifact: vi.fn()
}));
vi.mock("../src/application/workflow-version-artifact.service.js", () => ({
  compileAndPersistWorkflowVersion: mocks.compileCanonical
}));
vi.mock("../src/application/workflow-runtime-artifact.service.js", () => ({
  persistRegisteredWorkflowRuntimeArtifact: mocks.persistMapping
}));
vi.mock("@neuron/db", () => ({
  getWorkflowRuntimeArtifact: mocks.getRuntimeArtifact
}));

import { compileRegisterWorkflowVersionRuntimeArtifact } from "../src/application/workflow-runtime-registration.service.js";

const canonical: RuntimeArtifact = {
  identity: "orders", revision: "5", format: "clarity-assembly-v1",
  digest: `sha256:${"a".repeat(64)}`, content: { schemaVersion: 1 }
};
const providerArtifact: RuntimeArtifact = {
  identity: "orders", revision: "5", format: "xiron-assembly",
  digest: `sha256:${"b".repeat(64)}`, content: { apiVersion: "xiron/v1", kind: "Assembly" }
};
const reference = { provider: "xiron", artifactId: "orders-5", revision: "5", digest: "remote-hash" };

function compiler(overrides: Partial<WorkflowArtifactCompilerPort> = {}): WorkflowArtifactCompilerPort {
  return {
    providerId: "xiron", sourceFormat: "clarity-assembly-v1", targetFormat: "xiron-assembly",
    compile: vi.fn(async () => ({ ok: true as const, value: providerArtifact })),
    ...overrides
  };
}
function runtime(overrides: Partial<WorkflowRuntimePort> = {}): WorkflowRuntimePort {
  return {
    providerId: "xiron",
    capabilities: {
      artifactRegistration: true, instanceProvisioning: true, detachedExecution: true,
      executionInspection: true, resultRetrieval: true, cancellation: true,
      signals: true, eventStreaming: false
    },
    registerArtifact: vi.fn(async () => ({ ok: true as const, value: reference })),
    provision: vi.fn(), start: vi.fn(), inspect: vi.fn(), retrieveResult: vi.fn(),
    cancel: vi.fn(), publishSignal: vi.fn(),
    ...overrides
  };
}
const command = {
  workflowId: "workflow-1", userId: "user-1", versionNumber: 5, providerId: "xiron"
};

describe("compileRegisterWorkflowVersionRuntimeArtifact", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.compileCanonical.mockResolvedValue({ ok: true, value: canonical });
    mocks.persistMapping.mockResolvedValue({ ok: true, value: { id: "mapping-1" } });
    mocks.getRuntimeArtifact.mockResolvedValue(null);
  });

  it("compiles, registers and persists provider identity against canonical provenance", async () => {
    const runtimePort = runtime();
    const result = await compileRegisterWorkflowVersionRuntimeArtifact(command, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compiler()]),
      runtimeResolver: createWorkflowRuntimeResolver([runtimePort])
    });
    expect(result).toMatchObject({
      ok: true,
      value: {
        canonicalArtifact: canonical,
        compiledArtifact: { providerId: "xiron", sourceDigest: canonical.digest, artifact: providerArtifact },
        reference,
        mapping: { id: "mapping-1" }
      }
    });
    expect(runtimePort.registerArtifact).toHaveBeenCalledWith(providerArtifact, undefined);
    expect(mocks.persistMapping).toHaveBeenCalledWith({
      workflowId: command.workflowId, userId: command.userId, versionNumber: command.versionNumber,
      providerArtifactFormat: "xiron-assembly", reference
    });
  });

  it("reuses an owner-scoped provider mapping for the unchanged canonical version", async () => {
    const runtimePort = runtime();
    const mapping = {
      id: "mapping-existing",
      providerId: "xiron",
      canonicalDigest: canonical.digest,
      artifactFormat: "xiron-assembly",
      artifactId: "orders-5",
      artifactRevision: "5",
      artifactDigest: "remote-hash",
      metadata: { registrationStatus: "registered" }
    };
    mocks.getRuntimeArtifact.mockResolvedValue(mapping);
    const compilerPort = compiler();
    const result = await compileRegisterWorkflowVersionRuntimeArtifact(command, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compilerPort]),
      runtimeResolver: createWorkflowRuntimeResolver([runtimePort])
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        canonicalArtifact: canonical,
        reference: {
          provider: "xiron",
          artifactId: "orders-5",
          revision: "5",
          digest: "remote-hash",
          metadata: { registrationStatus: "registered" }
        },
        mapping
      }
    });
    expect(compilerPort.compile).not.toHaveBeenCalled();
    expect(runtimePort.registerArtifact).not.toHaveBeenCalled();
    expect(mocks.persistMapping).not.toHaveBeenCalled();
    expect(mocks.getRuntimeArtifact).toHaveBeenCalledWith({
      workflowId: command.workflowId,
      userId: command.userId,
      versionNumber: command.versionNumber,
      providerId: command.providerId
    });
  });

  it("rejects a stored provider mapping whose canonical digest differs", async () => {
    mocks.getRuntimeArtifact.mockResolvedValue({
      providerId: "xiron",
      canonicalDigest: `sha256:${"c".repeat(64)}`,
      artifactFormat: "xiron-assembly",
      artifactId: "orders-5",
      artifactRevision: "5",
      artifactDigest: null,
      metadata: null
    });
    const runtimePort = runtime();
    const result = await compileRegisterWorkflowVersionRuntimeArtifact(command, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compiler()]),
      runtimeResolver: createWorkflowRuntimeResolver([runtimePort])
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "WORKFLOW_RUNTIME_ARTIFACT_SOURCE_MISMATCH" }
    });
    expect(runtimePort.registerArtifact).not.toHaveBeenCalled();
    expect(mocks.persistMapping).not.toHaveBeenCalled();
  });

  it("fails closed when the provider compiler or runtime is not configured", async () => {
    const noCompiler = await compileRegisterWorkflowVersionRuntimeArtifact(command, {
      compilerResolver: createWorkflowArtifactCompilerResolver([]),
      runtimeResolver: createWorkflowRuntimeResolver([runtime()])
    });
    expect(noCompiler).toMatchObject({ ok: false, error: { code: "WORKFLOW_ARTIFACT_COMPILER_NOT_CONFIGURED" } });
    expect(mocks.compileCanonical).not.toHaveBeenCalled();

    const noRuntime = await compileRegisterWorkflowVersionRuntimeArtifact(command, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compiler()]),
      runtimeResolver: createWorkflowRuntimeResolver([])
    });
    expect(noRuntime).toMatchObject({ ok: false, error: { code: "WORKFLOW_RUNTIME_PROVIDER_NOT_CONFIGURED" } });
    expect(mocks.compileCanonical).not.toHaveBeenCalled();
  });

  it("normalizes the provider selection consistently across compiler and runtime resolution", async () => {
    const runtimePort = runtime();
    const result = await compileRegisterWorkflowVersionRuntimeArtifact({ ...command, providerId: " xiron " }, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compiler()]),
      runtimeResolver: createWorkflowRuntimeResolver([runtimePort])
    });
    expect(result).toMatchObject({ ok: true });
    expect(runtimePort.registerArtifact).toHaveBeenCalledTimes(1);
  });

  it("does not register or persist when provider compilation fails", async () => {
    const runtimePort = runtime();
    const result = await compileRegisterWorkflowVersionRuntimeArtifact(command, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compiler({
        compile: vi.fn(async () => ({
          ok: false as const, error: { code: "unsupported-node", message: "Unsupported node", retryable: false }
        }))
      })]),
      runtimeResolver: createWorkflowRuntimeResolver([runtimePort])
    });
    expect(result).toMatchObject({ ok: false, error: { code: "unsupported-node" } });
    expect(runtimePort.registerArtifact).not.toHaveBeenCalled();
    expect(mocks.persistMapping).not.toHaveBeenCalled();
  });

  it("does not persist provider references when registration fails or returns another provider", async () => {
    const failedRuntime = runtime({
      registerArtifact: vi.fn(async () => ({
        ok: false as const, error: { code: "runtime-unavailable", message: "Unavailable", retryable: true }
      }))
    });
    const failed = await compileRegisterWorkflowVersionRuntimeArtifact(command, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compiler()]),
      runtimeResolver: createWorkflowRuntimeResolver([failedRuntime])
    });
    expect(failed).toMatchObject({ ok: false, error: { code: "runtime-unavailable" } });
    expect(mocks.persistMapping).not.toHaveBeenCalled();

    const mismatchedRuntime = runtime({
      registerArtifact: vi.fn(async () => ({ ok: true as const, value: { ...reference, provider: "other" } }))
    });
    const mismatch = await compileRegisterWorkflowVersionRuntimeArtifact(command, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compiler()]),
      runtimeResolver: createWorkflowRuntimeResolver([mismatchedRuntime])
    });
    expect(mismatch).toMatchObject({ ok: false, error: { code: "WORKFLOW_RUNTIME_ARTIFACT_PROVIDER_MISMATCH" } });
    expect(mocks.persistMapping).not.toHaveBeenCalled();
  });

  it("requires registration capability and propagates abort before remote side effects", async () => {
    const unsupported = runtime({ capabilities: {
      artifactRegistration: false, instanceProvisioning: true, detachedExecution: true,
      executionInspection: true, resultRetrieval: true, cancellation: true, signals: true, eventStreaming: false
    }});
    const result = await compileRegisterWorkflowVersionRuntimeArtifact(command, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compiler()]),
      runtimeResolver: createWorkflowRuntimeResolver([unsupported])
    });
    expect(result).toMatchObject({ ok: false, error: { code: "WORKFLOW_RUNTIME_REGISTRATION_UNSUPPORTED" } });
    expect(unsupported.registerArtifact).not.toHaveBeenCalled();
    expect(mocks.compileCanonical).not.toHaveBeenCalled();

    mocks.compileCanonical.mockClear();
    const controller = new AbortController();
    controller.abort();
    const aborted = await compileRegisterWorkflowVersionRuntimeArtifact({ ...command, signal: controller.signal }, {
      compilerResolver: createWorkflowArtifactCompilerResolver([compiler()]),
      runtimeResolver: createWorkflowRuntimeResolver([runtime()])
    });
    expect(aborted).toMatchObject({ ok: false, error: { code: "WORKFLOW_RUNTIME_REGISTRATION_ABORTED" } });
    expect(mocks.compileCanonical).not.toHaveBeenCalled();
  });
});
