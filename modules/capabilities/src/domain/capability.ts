import { createIdentifier, err, ok, type Identifier, type Result } from "@repo/core";

export type CapabilityId = Identifier<"CapabilityId">;
export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };
export type JsonObject = { readonly [key: string]: JsonValue };

export interface CapabilitySchemaDocument {
  readonly dialect: "json-schema";
  readonly version: 1;
  readonly document: JsonObject;
}

/** A Neuron runtime address, not the identity of the visual catalogue entry. */
export interface NeuronCapabilityRuntimeReference {
  readonly provider: "neuron";
  readonly reference: string;
  readonly version: string;
}

export interface CapabilityTrustEvidence {
  readonly kind: "signature" | "attestation" | "review";
  readonly reference: string;
  readonly verifiedAt: string;
}

export interface CapabilityTrustMetadata {
  readonly publisherId: string;
  readonly publisherName: string;
  readonly source: "first-party" | "partner" | "community";
  readonly verification: "unverified" | "verified" | "revoked";
  readonly evidence: readonly CapabilityTrustEvidence[];
}

export interface CapabilityDefinition {
  readonly id: CapabilityId;
  readonly slug: string;
  readonly version: string;
  readonly displayName: string;
  readonly description: string;
  readonly runtime: NeuronCapabilityRuntimeReference;
  readonly input: CapabilitySchemaDocument;
  readonly output: CapabilitySchemaDocument;
  readonly trust: CapabilityTrustMetadata;
  readonly lifecycle: "active" | "deprecated" | "withdrawn";
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateCapabilityDefinitionInput {
  readonly id: string;
  readonly slug: string;
  readonly version: string;
  readonly displayName: string;
  readonly description: string;
  readonly runtime: NeuronCapabilityRuntimeReference;
  readonly input: CapabilitySchemaDocument;
  readonly output: CapabilitySchemaDocument;
  readonly trust: CapabilityTrustMetadata;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type CapabilityError =
  | { readonly code: "capabilities.invalid_id" | "capabilities.invalid_slug" | "capabilities.invalid_version" }
  | { readonly code: "capabilities.invalid_name" | "capabilities.invalid_runtime" }
  | { readonly code: "capabilities.invalid_schema"; readonly field: "input" | "output" }
  | { readonly code: "capabilities.invalid_trust" }
  | { readonly code: "capabilities.invalid_timestamp"; readonly field: "createdAt" | "updatedAt" };

const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const iso = (value: string) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

function isJson(value: unknown, seen = new Set<object>()): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  const valid = Array.isArray(value)
    ? value.every((item) => isJson(item, seen))
    : Object.getPrototypeOf(value) === Object.prototype &&
      Object.values(value as Record<string, unknown>).every((item) => isJson(item, seen));
  seen.delete(value);
  return valid;
}

function freezeJson<T extends JsonValue>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.values(value).forEach((item) => freezeJson(item as JsonValue));
    Object.freeze(value);
  }
  return value;
}

function validSchema(value: CapabilitySchemaDocument): boolean {
  return value.dialect === "json-schema" && value.version === 1 &&
    value.document !== null && typeof value.document === "object" && isJson(value.document);
}

export interface CapabilitiesDomain {
  create(input: CreateCapabilityDefinitionInput): Result<CapabilityDefinition, CapabilityError>;
}

export const capabilitiesDomain: CapabilitiesDomain = {
  create(input) {
    try { createIdentifier<"CapabilityId">(input.id); }
    catch { return err({ code: "capabilities.invalid_id" }); }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug)) return err({ code: "capabilities.invalid_slug" });
    if (!semver.test(input.version)) return err({ code: "capabilities.invalid_version" });
    if (!input.displayName.trim() || input.displayName !== input.displayName.trim()) return err({ code: "capabilities.invalid_name" });
    if (input.runtime.provider !== "neuron" || !input.runtime.reference.trim() || !semver.test(input.runtime.version)) {
      return err({ code: "capabilities.invalid_runtime" });
    }
    if (!validSchema(input.input)) return err({ code: "capabilities.invalid_schema", field: "input" });
    if (!validSchema(input.output)) return err({ code: "capabilities.invalid_schema", field: "output" });
    if (!input.description.trim() ||
      !input.trust.publisherId.trim() || !input.trust.publisherName.trim() ||
      !["first-party", "partner", "community"].includes(input.trust.source) ||
      !["unverified", "verified", "revoked"].includes(input.trust.verification) ||
      (input.trust.verification === "verified" && input.trust.evidence.length === 0) ||
      input.trust.evidence.some((evidence) =>
        !["signature", "attestation", "review"].includes(evidence.kind) ||
        !evidence.reference.trim() || !iso(evidence.verifiedAt))) {
      return err({ code: "capabilities.invalid_trust" });
    }
    if (!iso(input.createdAt)) return err({ code: "capabilities.invalid_timestamp", field: "createdAt" });
    if (!iso(input.updatedAt) || input.updatedAt < input.createdAt) return err({ code: "capabilities.invalid_timestamp", field: "updatedAt" });

    const inputSchema = freezeJson(structuredClone(input.input.document));
    const outputSchema = freezeJson(structuredClone(input.output.document));
    const definition: CapabilityDefinition = Object.freeze({
      ...input, id: createIdentifier<"CapabilityId">(input.id), displayName: input.displayName.trim(),
      runtime: Object.freeze({ ...input.runtime }),
      input: Object.freeze({ dialect: "json-schema", version: 1, document: inputSchema }),
      output: Object.freeze({ dialect: "json-schema", version: 1, document: outputSchema }),
      trust: Object.freeze({ ...input.trust, evidence: Object.freeze(input.trust.evidence.map((item) => Object.freeze({ ...item }))) }),
      lifecycle: "active",
    });
    return ok(definition);
  },
};
