import { createHash } from "node:crypto";
import { failure, success } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type { RuntimeArtifact } from "../ports/workflow-runtime.js";

export interface AssemblyNode {
  readonly id: string;
  readonly type: string;
  readonly config: Readonly<Record<string, unknown>>;
}
export interface AssemblyEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly sourceHandle?: string | null;
  readonly targetHandle?: string | null;
  readonly config?: Readonly<Record<string, unknown>>;
}
export interface AssemblySource {
  readonly workflowId: string;
  readonly revision: number;
  readonly nodes: readonly AssemblyNode[];
  readonly edges: readonly AssemblyEdge[];
  readonly configuration?: Readonly<Record<string, unknown>>;
}
export interface ImmutableAssembly {
  readonly identity: string;
  readonly revision: string;
  readonly digest: string;
  readonly format: "clarity-assembly-v1";
  readonly content: {
    readonly schemaVersion: 1;
    readonly workflowId: string;
    readonly revision: number;
    readonly nodes: readonly AssemblyNode[];
    readonly edges: readonly AssemblyEdge[];
  };
  readonly configuration?: Readonly<Record<string, unknown>>;
}

function canonical(value: unknown, path = "$", seen = new WeakSet<object>()): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`Non-finite number at ${path}`);
    return JSON.stringify(value);
  }
  if (typeof value !== "object") throw new TypeError(`Unsupported value at ${path}`);
  if (seen.has(value)) throw new TypeError(`Circular reference at ${path}`);
  seen.add(value);
  let result: string;
  if (Array.isArray(value)) {
    result = `[${value.map((entry, index) => canonical(entry, `${path}[${index}]`, seen)).join(",")}]`;
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError(`Non-plain object at ${path}`);
    const record = value as Record<string, unknown>;
    result = `{${Object.keys(record).sort().map(key => {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        throw new TypeError(`Unsafe object key at ${path}.${key}`);
      }
      return `${JSON.stringify(key)}:${canonical(record[key], `${path}.${key}`, seen)}`;
    }).join(",")}}`;
  }
  seen.delete(value);
  return result;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function invalid(code: string, message: string): Result<never> {
  return failure({ code, message, retryable: false });
}

/** Validates and deterministically compiles an editor graph into a content-addressed Assembly. */
export function compileAssembly(source: AssemblySource): Result<ImmutableAssembly> {
  if (!source.workflowId.trim() || !Number.isSafeInteger(source.revision) || source.revision < 1) {
    return invalid("ASSEMBLY_IDENTITY_INVALID", "Assembly requires a workflow ID and a positive safe-integer revision.");
  }
  if (!Array.isArray(source.nodes) || !Array.isArray(source.edges) || source.nodes.length === 0) {
    return invalid("ASSEMBLY_GRAPH_INVALID", "Assembly requires at least one node and valid node/edge collections.");
  }
  const nodeIds = new Set<string>();
  for (const node of source.nodes) {
    if (!node.id?.trim() || !node.type?.trim() || !node.config || typeof node.config !== "object" || Array.isArray(node.config)) {
      return invalid("ASSEMBLY_NODE_INVALID", "Every node requires a non-empty ID, type, and object configuration.");
    }
    if (nodeIds.has(node.id)) return invalid("ASSEMBLY_NODE_DUPLICATE", `Duplicate node ID: ${node.id}`);
    nodeIds.add(node.id);
  }
  const edgeIds = new Set<string>();
  for (const edge of source.edges) {
    if (!edge.id?.trim() || !edge.source?.trim() || !edge.target?.trim()) {
      return invalid("ASSEMBLY_EDGE_INVALID", "Every edge requires a non-empty ID, source, and target.");
    }
    if (edgeIds.has(edge.id)) return invalid("ASSEMBLY_EDGE_DUPLICATE", `Duplicate edge ID: ${edge.id}`);
    edgeIds.add(edge.id);
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      return invalid("ASSEMBLY_EDGE_ENDPOINT_MISSING", `Edge ${edge.id} references a node that is not in this Assembly.`);
    }
  }

  try {
    const nodes = [...source.nodes].map(node => ({
      id: node.id, type: node.type, config: node.config
    })).sort((a, b) => a.id.localeCompare(b.id));
    const edges = [...source.edges].map(edge => ({
      id: edge.id, source: edge.source, target: edge.target,
      sourceHandle: edge.sourceHandle ?? null, targetHandle: edge.targetHandle ?? null,
      config: edge.config ?? {}
    })).sort((a, b) => a.id.localeCompare(b.id));
    const content = {
      schemaVersion: 1 as const,
      workflowId: source.workflowId,
      revision: source.revision,
      nodes,
      edges
    };
    const configuration = source.configuration;
    const canonicalPayload = canonical({ content, configuration: configuration ?? null });
    const digest = `sha256:${createHash("sha256").update(canonicalPayload, "utf8").digest("hex")}`;
    // Parse the canonical payload to detach the artifact from mutable editor objects,
    // then recursively freeze every nested object and collection.
    const snapshot = JSON.parse(canonicalPayload) as { content: typeof content; configuration: typeof configuration | null };
    return success(deepFreeze({
      identity: source.workflowId,
      revision: String(source.revision),
      digest,
      format: "clarity-assembly-v1" as const,
      content: snapshot.content,
      ...(snapshot.configuration ? { configuration: snapshot.configuration } : {})
    }));
  } catch (error) {
    return invalid("ASSEMBLY_CONTENT_NOT_SERIALIZABLE", error instanceof Error ? error.message : "Assembly contains unsupported data.");
  }
}
