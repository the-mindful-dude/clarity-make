import { describe, expect, it, vi } from "vitest";
import { createWorkflowRuntimeApplication, createWorkflowRuntimeResolver } from "../src/server.js";
import type {
  RuntimeArtifact, RuntimeArtifactReference, RuntimeExecution, RuntimeInstance, WorkflowRuntimePort
} from "../src/client.js";

const artifact: RuntimeArtifact = {
  identity: "orders", revision: "3", format: "xiron-assembly", content: { nodes: [] }
};
const reference: RuntimeArtifactReference = {
  provider: "xiron", artifactId: "orders", revision: "3", digest: "sha256:abc"
};
const instance: RuntimeInstance = {
  id: "instance-1", provider: "xiron", artifact: reference, status: "ready"
};
const execution: RuntimeExecution = {
  id: "execution-1", instanceId: instance.id, status: "accepted", providerStatus: "accepted"
};

function fakeRuntime(overrides: Partial<WorkflowRuntimePort> = {}): WorkflowRuntimePort {
  return {
    providerId: "xiron",
    capabilities: {
      artifactRegistration: true, instanceProvisioning: true, detachedExecution: true,
      executionInspection: true, resultRetrieval: true, cancellation: true, signals: true, eventStreaming: false
    },
    registerArtifact: vi.fn(async () => ({ ok: true as const, value: reference })),
    provision: vi.fn(async () => ({ ok: true as const, value: instance })),
    start: vi.fn(async () => ({ ok: true as const, value: execution })),
    inspect: vi.fn(), retrieveResult: vi.fn(), cancel: vi.fn(), publishSignal: vi.fn(),
    ...overrides
  };
}

const command = {
  providerId: "xiron",
  artifact,
  execution: { input: { orderId: "order-1" }, waitForCompletion: false, idempotencyKey: "launch-order-1" }
};

describe("provider-neutral workflow runtime application", () => {
  it("registers, provisions and starts through the explicitly selected provider", async () => {
    const runtime = fakeRuntime();
    const app = createWorkflowRuntimeApplication(createWorkflowRuntimeResolver([runtime]));
    await expect(app.launch(command)).resolves.toEqual({
      ok: true, value: { providerId: "xiron", artifact: reference, instance, execution }
    });
    expect(runtime.registerArtifact).toHaveBeenCalledWith(artifact, undefined);
    expect(runtime.provision).toHaveBeenCalledWith(reference, undefined);
    expect(runtime.start).toHaveBeenCalledWith(instance.id, command.execution, undefined);
  });

  it("fails closed when the provider is missing without invoking any runtime", async () => {
    const runtime = fakeRuntime();
    const app = createWorkflowRuntimeApplication(createWorkflowRuntimeResolver([runtime]));
    await expect(app.launch({ ...command, providerId: "missing" })).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_RUNTIME_PROVIDER_NOT_CONFIGURED", retryable: false }
    });
    expect(runtime.registerArtifact).not.toHaveBeenCalled();
  });

  it("rejects missing idempotency keys and unsupported detached execution before side effects", async () => {
    const runtime = fakeRuntime({ capabilities: { ...fakeRuntime().capabilities, detachedExecution: false } });
    const app = createWorkflowRuntimeApplication(createWorkflowRuntimeResolver([runtime]));
    await expect(app.launch({ ...command, execution: { ...command.execution, idempotencyKey: "" } })).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_EXECUTION_IDEMPOTENCY_REQUIRED" }
    });
    await expect(app.launch(command)).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_RUNTIME_CAPABILITY_UNAVAILABLE" }
    });
    expect(runtime.registerArtifact).not.toHaveBeenCalled();
  });

  it("stops at the first failed provider operation and preserves its error", async () => {
    const runtime = fakeRuntime({
      provision: vi.fn(async () => ({ ok: false as const, error: { code: "quota", message: "Capacity exhausted", retryable: true } }))
    });
    const app = createWorkflowRuntimeApplication(createWorkflowRuntimeResolver([runtime]));
    await expect(app.launch(command)).resolves.toMatchObject({
      ok: false, error: { code: "quota", message: "Capacity exhausted", retryable: true }
    });
    expect(runtime.start).not.toHaveBeenCalled();
  });

  it("rejects cross-provider artifacts and instances before starting execution", async () => {
    const wrongArtifact = { ...reference, provider: "other" };
    const runtime = fakeRuntime({
      registerArtifact: vi.fn(async () => ({ ok: true as const, value: wrongArtifact }))
    });
    const app = createWorkflowRuntimeApplication(createWorkflowRuntimeResolver([runtime]));
    await expect(app.launch(command)).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_RUNTIME_PROVIDER_MISMATCH" }
    });
    expect(runtime.provision).not.toHaveBeenCalled();
  });

  it("rejects an instance provisioned for a different artifact revision", async () => {
    const runtime = fakeRuntime({
      provision: vi.fn(async () => ({
        ok: true as const,
        value: { ...instance, artifact: { ...reference, revision: "2" } }
      }))
    });
    const app = createWorkflowRuntimeApplication(createWorkflowRuntimeResolver([runtime]));
    await expect(app.launch(command)).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_RUNTIME_ARTIFACT_MISMATCH" }
    });
    expect(runtime.start).not.toHaveBeenCalled();
  });

  it("propagates abort signals and does not start after cancellation between stages", async () => {
    const controller = new AbortController();
    const runtime = fakeRuntime({
      registerArtifact: vi.fn(async () => {
        controller.abort();
        return { ok: true as const, value: reference };
      })
    });
    const app = createWorkflowRuntimeApplication(createWorkflowRuntimeResolver([runtime]));
    await expect(app.launch({ ...command, signal: controller.signal })).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_LAUNCH_ABORTED" }
    });
    expect(runtime.registerArtifact).toHaveBeenCalledWith(artifact, controller.signal);
    expect(runtime.provision).not.toHaveBeenCalled();
  });

  it("rejects executions that claim a different instance than the provisioned one", async () => {
    const runtime = fakeRuntime({
      start: vi.fn(async () => ({ ok: true as const, value: { ...execution, instanceId: "foreign-instance" } }))
    });
    const app = createWorkflowRuntimeApplication(createWorkflowRuntimeResolver([runtime]));
    await expect(app.launch(command)).resolves.toMatchObject({
      ok: false, error: { code: "WORKFLOW_RUNTIME_INSTANCE_MISMATCH" }
    });
  });
});
