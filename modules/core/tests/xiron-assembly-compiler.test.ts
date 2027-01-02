import { describe, expect, it, vi } from "vitest";
import {
  compileAssembly,
  createXironAssemblyCompiler,
  createWorkflowArtifactCompilationApplication,
  createWorkflowArtifactCompilerResolver
} from "../src/server.js";
import type { RuntimeArtifact } from "../src/client.js";

const compiledSource = compileAssembly({
  workflowId: "orders",
  revision: 7,
  nodes: [
    { id: "validate", type: "operation", config: { operation: "orders.validate" } },
    { id: "persist", type: "operation", config: { operation: "orders.persist" } }
  ],
  edges: [{ id: "validate-persist", source: "validate", target: "persist", sourceHandle: "result", targetHandle: "order" }]
});
if (!compiledSource.ok) throw new Error(compiledSource.error.message);
const artifact: RuntimeArtifact = compiledSource.value;
const nodeCompiler = {
  nodeType: "operation",
  compile: vi.fn((node: { id: string; config: Readonly<Record<string, unknown>> }) => ({
    ok: true as const,
    value: {
      executor: { name: "xiron:core:set" },
      params: [{ name: "order", type: "any" as const, required: true, nullable: false }],
      results: [{ name: "result", type: "any" as const, required: true, nullable: false }],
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
    const reorderedSource = compileAssembly({
      workflowId: artifact.identity,
      revision: Number(artifact.revision),
      nodes: [...(artifact.content as { nodes: Array<{id:string;type:string;config:Readonly<Record<string,unknown>>}> }).nodes].reverse(),
      edges: [...(artifact.content as { edges: Array<{id:string;source:string;target:string;sourceHandle?:string|null;targetHandle?:string|null;config?:Readonly<Record<string,unknown>>}> }).edges].reverse(),
    });
    expect(reorderedSource.ok).toBe(true);
    if (!reorderedSource.ok) return;
    const second = await compiler.compile(reorderedSource.value);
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
      ok: false, error: { code: "XIRON_CAPABILITY_TRANSLATION_INVALID" }
    });
  });


  it("rejects content tampering when the supplied canonical digest is unchanged", async () => {
    const compiler = createXironAssemblyCompiler({ nodeCompilers: [nodeCompiler], edgeCompiler });
    const tampered = {
      ...artifact,
      content: {
        ...(artifact.content as object),
        nodes: (artifact.content as { nodes: Array<{id:string;type:string;config:Record<string,unknown>}> }).nodes.map(node =>
          node.id === "validate" ? { ...node, config: { operation: "orders.delete" } } : node
        )
      }
    };
    await expect(compiler.compile(tampered)).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_SOURCE_DIGEST_MISMATCH" }
    });
  });

  it("rejects bindings to undeclared target inputs and source outputs", async () => {
    const invalidTarget = createXironAssemblyCompiler({
      nodeCompilers: [nodeCompiler],
      edgeCompiler: { compile: () => ({ ok: true as const, value: {
        mappings: [{ target: "not-an-input", source: { kind: "capabilityResult", path: ["result"] } }]
      }}) }
    });
    await expect(invalidTarget.compile(artifact)).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_BINDING_REFERENCE_INVALID" }
    });
    const invalidSource = createXironAssemblyCompiler({
      nodeCompilers: [nodeCompiler],
      edgeCompiler: { compile: () => ({ ok: true as const, value: {
        mappings: [{ target: "order", source: { kind: "capabilityResult", path: ["missing"] } }]
      }}) }
    });
    await expect(invalidSource.compile(artifact)).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_BINDING_SOURCE_PORT_INVALID" }
    });
  });


  it("rejects ambiguous bindings that assign the same capability input more than once", async () => {
    const source = compileAssembly({
      workflowId: "ambiguous",
      revision: 1,
      nodes: [
        { id: "first", type: "operation", config: { operation: "source.first" } },
        { id: "second", type: "operation", config: { operation: "source.second" } },
        { id: "target", type: "operation", config: { operation: "target.merge" } }
      ],
      edges: [
        { id: "first-target", source: "first", target: "target", sourceHandle: "result", targetHandle: "order" },
        { id: "second-target", source: "second", target: "target", sourceHandle: "result", targetHandle: "order" }
      ]
    });
    expect(source.ok).toBe(true);
    if (!source.ok) return;
    const compiler = createXironAssemblyCompiler({ nodeCompilers: [nodeCompiler], edgeCompiler });
    await expect(compiler.compile(source.value)).resolves.toMatchObject({
      ok: false,
      error: { code: "XIRON_BINDING_TARGET_CONFLICT" }
    });
  });

  it("rejects duplicate node compiler registrations", () => {
    expect(() => createXironAssemblyCompiler({ nodeCompilers: [nodeCompiler, nodeCompiler], edgeCompiler })).toThrow(/registered more than once/);
  });
});
