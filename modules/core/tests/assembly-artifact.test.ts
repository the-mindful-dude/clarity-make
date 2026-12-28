import { describe, expect, it } from "vitest";
import { compileAssembly } from "../src/assemblies/assembly-artifact.js";

const base = {
  workflowId: "workflow-1",
  revision: 4,
  nodes: [
    { id: "b", type: "http", config: { url: "https://example.test", headers: { z: 1, a: 2 } } },
    { id: "a", type: "trigger", config: {} }
  ],
  edges: [{ id: "edge-1", source: "a", target: "b", sourceHandle: "out" }]
};

describe("immutable Assembly artifact compiler", () => {
  it("creates a deterministic content-addressed artifact independent of graph array ordering", () => {
    const first = compileAssembly(base);
    const second = compileAssembly({ ...base, nodes: [...base.nodes].reverse(), edges: [...base.edges].reverse() });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.value.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(first.value.digest).toBe(second.value.digest);
    expect(first.value.content.nodes.map(node => node.id)).toEqual(["a", "b"]);
  });

  it("detaches editor objects and recursively freezes the artifact snapshot", () => {
    const mutableConfig = { nested: { enabled: true } };
    const result = compileAssembly({ ...base, nodes: [{ id: "a", type: "trigger", config: mutableConfig }], edges: [] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    mutableConfig.nested.enabled = false;
    expect(result.value.content.nodes[0]?.config).toEqual({ nested: { enabled: true } });
    expect(Object.isFrozen(result.value.content.nodes[0]?.config.nested)).toBe(true);
  });

  it("changes the digest when executable configuration changes", () => {
    const first = compileAssembly(base);
    const changed = compileAssembly({ ...base, nodes: base.nodes.map(node => node.id === "b" ? { ...node, config: { url: "https://different.test" } } : node) });
    expect(first.ok && changed.ok).toBe(true);
    if (first.ok && changed.ok) expect(first.value.digest).not.toBe(changed.value.digest);
  });

  it("rejects missing identity, invalid revisions, empty graphs and duplicate node IDs", () => {
    expect(compileAssembly({ ...base, workflowId: " " })).toMatchObject({ ok: false, error: { code: "ASSEMBLY_IDENTITY_INVALID" } });
    expect(compileAssembly({ ...base, revision: 0 })).toMatchObject({ ok: false, error: { code: "ASSEMBLY_IDENTITY_INVALID" } });
    expect(compileAssembly({ ...base, nodes: [] })).toMatchObject({ ok: false, error: { code: "ASSEMBLY_GRAPH_INVALID" } });
    expect(compileAssembly({ ...base, nodes: [base.nodes[0], base.nodes[0]] })).toMatchObject({ ok: false, error: { code: "ASSEMBLY_NODE_DUPLICATE" } });
  });

  it("rejects duplicate edges and edges referencing missing nodes", () => {
    expect(compileAssembly({ ...base, edges: [base.edges[0], base.edges[0]] })).toMatchObject({ ok: false, error: { code: "ASSEMBLY_EDGE_DUPLICATE" } });
    expect(compileAssembly({ ...base, edges: [{ ...base.edges[0], target: "missing" }] })).toMatchObject({ ok: false, error: { code: "ASSEMBLY_EDGE_ENDPOINT_MISSING" } });
  });

  it("rejects cyclic and non-JSON executable configuration", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(compileAssembly({ ...base, nodes: [{ id: "a", type: "trigger", config: circular }], edges: [] })).toMatchObject({ ok: false, error: { code: "ASSEMBLY_CONTENT_NOT_SERIALIZABLE" } });
    expect(compileAssembly({ ...base, nodes: [{ id: "a", type: "trigger", config: { value: Number.NaN } }], edges: [] })).toMatchObject({ ok: false, error: { code: "ASSEMBLY_CONTENT_NOT_SERIALIZABLE" } });
  });

  it("normalizes omitted edge handles and configuration", () => {
    const result = compileAssembly({ ...base, edges: [{ id: "edge-1", source: "a", target: "b" }] });
    expect(result).toMatchObject({ ok: true, value: { format: "clarity-assembly-v1", content: { schemaVersion: 1, edges: [{ sourceHandle: null, targetHandle: null, config: {} }] } } });
  });
});
