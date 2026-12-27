import { createHash } from "node:crypto";
import { failure, success } from "../../contracts/result.js";
import type { Result } from "../../contracts/result.js";
import type { WorkflowArtifactCompilerPort } from "../../ports/workflow-artifact-compiler.js";
import type { RuntimeArtifact } from "../../ports/workflow-runtime.js";

export interface ClarityAssemblyNode {
  readonly id: string;
  readonly type: string;
  readonly config: Readonly<Record<string, unknown>>;
}
export interface ClarityAssemblyEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly sourceHandle?: string | null;
  readonly targetHandle?: string | null;
  readonly config?: Readonly<Record<string, unknown>>;
}
export interface XironPort {
  readonly name: string;
  readonly type: "any" | "string" | "number" | "boolean" | "object" | "array";
  readonly required: boolean;
  readonly nullable: boolean;
  readonly rules?: Readonly<Record<string, unknown>>;
}
export interface XironCapabilityTranslation {
  readonly executor: {
    readonly name: string;
    readonly version?: string;
    readonly registry?: string;
    readonly runtimeConfig?: Readonly<Record<string, unknown>>;
  };
  readonly params: readonly XironPort[];
  readonly results: readonly XironPort[];
  readonly config?: Readonly<Record<string, unknown>>;
}
export interface XironBindingTranslation {
  readonly mappings: readonly {
    readonly target: string;
    readonly source: Readonly<Record<string, unknown>>;
  }[];
  readonly validations?: readonly { readonly expression: string; readonly message: string }[];
}
export interface XironNodeCompiler {
  readonly nodeType: string;
  compile(node: ClarityAssemblyNode): Result<XironCapabilityTranslation>;
}
export interface XironEdgeCompiler {
  compile(
    edge: ClarityAssemblyEdge,
    source: ClarityAssemblyNode,
    target: ClarityAssemblyNode
  ): Result<XironBindingTranslation>;
}
export interface XironAssemblyCompilerOptions {
  readonly nodeCompilers: readonly XironNodeCompiler[];
  readonly edgeCompiler: XironEdgeCompiler;
  readonly params?: readonly XironPort[];
  readonly result?: {
    readonly schema: readonly XironPort[];
    readonly fields: readonly { readonly name: string; readonly source: Readonly<Record<string, unknown>> }[];
  };
}

interface XironCapabilityManifest {
  readonly name: string;
  readonly executor: XironCapabilityTranslation["executor"];
  readonly params: readonly XironPort[];
  readonly results: readonly XironPort[];
  readonly config?: Readonly<Record<string, unknown>>;
}
interface XironBindingManifest {
  readonly from: string;
  readonly to: string;
  readonly mappings: XironBindingTranslation["mappings"];
  readonly validations: NonNullable<XironBindingTranslation["validations"]>;
}
interface XironAssemblyManifest {
  readonly apiVersion: "xiron/v1";
  readonly kind: "Assembly";
  readonly capabilities: readonly XironCapabilityManifest[];
  readonly bindings: readonly XironBindingManifest[];
  readonly params?: readonly XironPort[];
  readonly result?: XironAssemblyCompilerOptions["result"];
}

function invalid(code: string, message: string): Result<never> {
  return failure({ code, message, retryable: false });
}
function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new TypeError("Xiron manifest contains a non-JSON value.");
    return encoded;
  }
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validateSource(artifact: RuntimeArtifact): Result<{ nodes: ClarityAssemblyNode[]; edges: ClarityAssemblyEdge[] }> {
  if (artifact.format !== "clarity-assembly-v1" || !artifact.identity.trim() || !artifact.revision.trim() ||
      !artifact.digest || !/^sha256:[a-f0-9]{64}$/.test(artifact.digest) || !isRecord(artifact.content)) {
    return invalid("XIRON_SOURCE_ARTIFACT_INVALID", "Xiron compilation requires a valid canonical Clarity Assembly artifact.");
  }
  const content = artifact.content;
  if (content.schemaVersion !== 1 || content.workflowId !== artifact.identity ||
      String(content.revision) !== artifact.revision || !Array.isArray(content.nodes) ||
      !Array.isArray(content.edges) || content.nodes.length === 0) {
    return invalid("XIRON_SOURCE_GRAPH_INVALID", "Canonical Assembly content does not match its immutable identity, revision, or graph schema.");
  }
  const nodes = content.nodes as ClarityAssemblyNode[];
  const edges = content.edges as ClarityAssemblyEdge[];
  const ids = new Set<string>();
  for (const node of nodes) {
    if (!isRecord(node) || typeof node.id !== "string" || !node.id.trim() ||
        typeof node.type !== "string" || !node.type.trim() || !isRecord(node.config) || ids.has(node.id)) {
      return invalid("XIRON_SOURCE_NODE_INVALID", "Canonical Assembly contains an invalid or duplicate node.");
    }
    ids.add(node.id);
  }
  const edgeIds = new Set<string>();
  for (const edge of edges) {
    if (!isRecord(edge) || typeof edge.id !== "string" || !edge.id.trim() ||
        typeof edge.source !== "string" || typeof edge.target !== "string" ||
        !ids.has(edge.source) || !ids.has(edge.target) || edgeIds.has(edge.id)) {
      return invalid("XIRON_SOURCE_EDGE_INVALID", "Canonical Assembly contains an invalid, duplicate, or dangling edge.");
    }
    edgeIds.add(edge.id);
  }
  return success({ nodes, edges });
}

/**
 * Compiles Clarity graph structure into Xiron's documented xiron/v1 Assembly
 * manifest. Node semantics are supplied explicitly by registered translators;
 * this adapter never guesses what a Clarity node type means.
 */
export function createXironAssemblyCompiler(options: XironAssemblyCompilerOptions): WorkflowArtifactCompilerPort {
  const compilers = new Map<string, XironNodeCompiler>();
  for (const compiler of options.nodeCompilers) {
    const type = compiler.nodeType.trim();
    if (!type) throw new TypeError("Xiron node compiler nodeType must not be empty.");
    if (compilers.has(type)) throw new TypeError(`Xiron node compiler "${type}" is registered more than once.`);
    compilers.set(type, compiler);
  }

  return {
    providerId: "xiron",
    sourceFormat: "clarity-assembly-v1",
    targetFormat: "xiron-assembly",
    async compile(artifact, signal) {
      const source = validateSource(artifact);
      if (!source.ok) return source;
      if (signal?.aborted) return failure({
        code: "XIRON_COMPILATION_ABORTED",
        message: "Xiron Assembly compilation was aborted.",
        retryable: true
      });

      const nodesById = new Map(source.value.nodes.map(node => [node.id, node]));
      const capabilities: XironCapabilityManifest[] = [];
      for (const node of [...source.value.nodes].sort((a, b) => a.id.localeCompare(b.id))) {
        const compiler = compilers.get(node.type);
        if (!compiler) return invalid("XIRON_NODE_TYPE_UNSUPPORTED", `No Xiron node translator is registered for Clarity node type "${node.type}".`);
        let translated: Result<XironCapabilityTranslation>;
        try { translated = compiler.compile(node); } catch (error) {
          return invalid("XIRON_NODE_COMPILATION_FAILED", error instanceof Error ? error.message : `Node "${node.id}" could not be compiled.`);
        }
        if (!translated.ok) return translated;
        if (!translated.value.executor?.name?.trim() || !Array.isArray(translated.value.params) || !Array.isArray(translated.value.results)) {
          return invalid("XIRON_CAPABILITY_TRANSLATION_INVALID", `Node translator for "${node.type}" returned an invalid capability contract.`);
        }
        capabilities.push({
          name: node.id,
          executor: translated.value.executor,
          params: translated.value.params,
          results: translated.value.results,
          ...(translated.value.config ? { config: translated.value.config } : {})
        });
      }

      const bindings: XironBindingManifest[] = [];
      for (const edge of [...source.value.edges].sort((a, b) => a.id.localeCompare(b.id))) {
        const from = nodesById.get(edge.source)!;
        const to = nodesById.get(edge.target)!;
        let translated: Result<XironBindingTranslation>;
        try { translated = options.edgeCompiler.compile(edge, from, to); } catch (error) {
          return invalid("XIRON_EDGE_COMPILATION_FAILED", error instanceof Error ? error.message : `Edge "${edge.id}" could not be compiled.`);
        }
        if (!translated.ok) return translated;
        if (!Array.isArray(translated.value.mappings) ||
            (translated.value.validations !== undefined && !Array.isArray(translated.value.validations))) {
          return invalid("XIRON_BINDING_TRANSLATION_INVALID", `Edge translator returned an invalid binding for edge "${edge.id}".`);
        }
        bindings.push({
          from: edge.source,
          to: edge.target,
          mappings: translated.value.mappings,
          validations: translated.value.validations ?? []
        });
      }

      if (signal?.aborted) return failure({
        code: "XIRON_COMPILATION_ABORTED",
        message: "Xiron Assembly compilation was aborted.",
        retryable: true
      });
      const manifest: XironAssemblyManifest = {
        apiVersion: "xiron/v1",
        kind: "Assembly",
        capabilities,
        bindings,
        ...(options.params ? { params: options.params } : {}),
        ...(options.result ? { result: options.result } : {})
      };
      try {
        const content = JSON.parse(stableJson(manifest)) as XironAssemblyManifest;
        const digest = `sha256:${createHash("sha256").update(stableJson(content), "utf8").digest("hex")}`;
        return success({
          identity: artifact.identity,
          revision: artifact.revision,
          format: "xiron-assembly",
          digest,
          content
        });
      } catch (error) {
        return invalid("XIRON_MANIFEST_NOT_SERIALIZABLE", error instanceof Error ? error.message : "The Xiron manifest contains unsupported data.");
      }
    }
  };
}
