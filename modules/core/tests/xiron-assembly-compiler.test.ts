import { describe, expect, it, vi } from "vitest";
import {
  createXironAssemblyCompiler,
  createWorkflowArtifactCompilationApplication,
  createWorkflowArtifactCompilerResolver
} from "../src/server.js";
import type { RuntimeArtifact } from "../src/client.js";

const artifact: RuntimeArtifact = {
  identity: "orders", revision: "7", format: "clarity-assembly-v1",
  digest: `sha256:${"a".repeat(64)}`,
  content: {
    schemaVersion: 1, workflowId: "orders", revision: 7,
    nodes: [
      { id: "validate", type: "operation", config: { operation: "orders.validate" } },
      { id: "persist", type: "operation", config: { operation: "orders.persist" } }
    ],
    edges: [{ id: "validate-persist", source: "validate", target: "persist", sourceHandle: "result", targetHandle: "order" }]
  }
};
const nodeCompiler = {
  nodeType: "operation",
  compile: vi.fn((node: { id: string; config: Readonly<Record<string, unknown>> }) => ({
    ok: true as const,
    value: {
      executor: { name: "xiron:core:set" },
      params: [{ name: "value", type: "any" as const, required: true, nullable: false }],
      results: [{ name: "value", type: "any" as const, required: true, nullable: false }],
      config: { operation: node.config.operation }
    }
  }))
};
const edgeCompiler = {
  compile: vi.fn((edge: { sourceHandle?: string | null; targetHandle?: string | null }) => ({
    ok: true as const,
    value: {
      mappings: [{
        target: edge.targetHandle ?? "value",
        source: { kind: "capabilityResult", path: [edge.sourceHandle ?? "value"] }
      }]
    }
  }))
};

describe("Xiron Assembly compiler", () => {
  it("emits the pinned Xiron v1 capability and binding manifest contract", async () => {
    const compiler = createXironAssemblyCompiler({ nodeCompilers: [nodeCompiler], edgeCompiler });
    const result = await compiler.compile(artifact);
    expect(result).toMatchObject({
      ok: true,
      value: {
        identity: "orders", revision: "7", format: "xiron-assembly",
        content: {
          apiVersion: "xiron/v1", kind: "Assembly",
          capabilities: [
            { name: "persist", executor: { name: "xiron:core:set" } },
            { name: "validate", executor: { name: "xiron:core:set" } }
          ],
          bindings: [{
            from: "validate", to: "persist",
            mappings: [{ target: "order", source: { kind: "capabilityResult", path: ["result"] } }],
            validations: []
          }]
        }
      }
    });
    expect(nodeCompiler.compile).toHaveBeenCalledTimes(2);
    expect(edgeCompiler.compile).toHaveBeenCalledTimes(1);
  });

  it("fails closed for unsupported Clarity node types instead of guessing semantics", async () => {
    const compiler = createXironAssemblyCompiler({ nodeCompilers: [], edgeCompiler });
    await expect(compiler.compile(artifact)).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_NODE_TYPE_UNSUPPORTED" }
    });
  });

  it("preserves node and edge translator errors", async () => {
    const nodeFailure = createXironAssemblyCompiler({
      nodeCompilers: [{ nodeType: "operation", compile: () => ({
        ok: false as const, error: { code: "executor-unavailable", message: "No executor", retryable: false }
      }) }],
      edgeCompiler
    });
    await expect(nodeFailure.compile(artifact)).resolves.toMatchObject({
      ok: false, error: { code: "executor-unavailable" }
    });
    const edgeFailure = createXironAssemblyCompiler({
      nodeCompilers: [nodeCompiler],
      edgeCompiler: { compile: () => ({
        ok: false as const, error: { code: "binding-invalid", message: "No mapping", retryable: false }
      }) }
    });
    await expect(edgeFailure.compile(artifact)).resolves.toMatchObject({
      ok: false, error: { code: "binding-invalid" }
    });
  });

  it("rejects malformed source graphs and mismatched immutable identity", async () => {
    const compiler = createXironAssemblyCompiler({ nodeCompilers: [nodeCompiler], edgeCompiler });
    await expect(compiler.compile({ ...artifact, digest: "sha256:bad" })).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_SOURCE_ARTIFACT_INVALID" }
    });
    await expect(compiler.compile({ ...artifact, content: { ...(artifact.content as object), workflowId: "other" } })).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_SOURCE_GRAPH_INVALID" }
    });
    await expect(compiler.compile({ ...artifact, content: { ...(artifact.content as object), edges: [{ id: "dangling", source: "missing", target: "persist" }] } })).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_SOURCE_EDGE_INVALID" }
    });
  });

  it("emits deterministic provider artifacts and observes cancellation", async () => {
    const compiler = createXironAssemblyCompiler({ nodeCompilers: [nodeCompiler], edgeCompiler });
    const first = await compiler.compile(artifact);
    const reordered = {
      ...artifact,
      content: { ...(artifact.content as object), nodes: [...(artifact.content as { nodes: unknown[] }).nodes].reverse() }
    };
    const second = await compiler.compile(reordered);
    expect(first).toEqual(second);
    const controller = new AbortController();
    controller.abort();
    await expect(compiler.compile(artifact, controller.signal)).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_COMPILATION_ABORTED" }
    });
  });


  it("integrates with provider-neutral compiler resolution without coupling the application service to Xiron", async () => {
    const xiron = createXironAssemblyCompiler({ nodeCompilers: [nodeCompiler], edgeCompiler });
    const application = createWorkflowArtifactCompilationApplication(
      createWorkflowArtifactCompilerResolver([xiron])
    );
    await expect(application.compile({ providerId: "xiron", artifact })).resolves.toMatchObject({
      ok: true,
      value: {
        providerId: "xiron",
        sourceFormat: "clarity-assembly-v1",
        sourceDigest: artifact.digest,
        artifact: { format: "xiron-assembly", content: { apiVersion: "xiron/v1", kind: "Assembly" } }
      }
    });
  });

  it("rejects provider manifests containing values outside JSON", async () => {
    const invalidNodeCompiler = {
      nodeType: "operation",
      compile: () => ({
        ok: true as const,
        value: {
          executor: { name: "xiron:core:set", runtimeConfig: { invalid: BigInt(1) } },
          params: [],
          results: []
        }
      })
    };
    const compiler = createXironAssemblyCompiler({ nodeCompilers: [invalidNodeCompiler], edgeCompiler });
    await expect(compiler.compile(artifact)).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_MANIFEST_NOT_SERIALIZABLE" }
    });
  });

  it("rejects duplicate node compiler registrations", () => {
    expect(() => createXironAssemblyCompiler({ nodeCompilers: [nodeCompiler, nodeCompiler], edgeCompiler })).toThrow(/registered more than once/);
  });
});
