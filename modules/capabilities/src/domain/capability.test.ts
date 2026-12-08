import { describe, expect, it } from "vitest";
import { capabilitiesDomain } from "./capability.js";

const schema = { dialect: "json-schema" as const, version: 1 as const, document: { type: "object", properties: { prompt: { type: "string" } } } };
const input = {
  id: "visual-capability-1", slug: "text-generator", version: "1.2.0", displayName: "Text generator",
  description: "Generates text.", runtime: { provider: "neuron" as const, reference: "runtime/text-generator", version: "2.0.0" },
  input: schema, output: schema,
  trust: { publisherId: "publisher-1", publisherName: "Clarity", source: "first-party" as const, verification: "verified" as const,
    evidence: [{ kind: "signature" as const, reference: "attestation:1", verifiedAt: "2026-12-07T08:00:00.000Z" }] },
  createdAt: "2026-12-07T08:00:00.000Z", updatedAt: "2026-12-07T08:00:00.000Z",
};

describe("Capability definition domain", () => {
  it("keeps visual identity separate from the Neuron runtime reference", () => {
    const result = capabilitiesDomain.create(input);
    expect(result).toMatchObject({ ok: true, value: { id: "visual-capability-1", runtime: { reference: "runtime/text-generator" }, version: "1.2.0" } });
  });
  it("preserves immutable JSON-safe input and output schema documents", () => {
    const result = capabilitiesDomain.create(input);
    expect(result.ok).toBe(true);
    if (result.ok) expect(Object.isFrozen(result.value.input.document)).toBe(true);
  });
  it("rejects invalid versions and verified trust metadata without evidence", () => {
    expect(capabilitiesDomain.create({ ...input, version: "latest" })).toMatchObject({ ok: false, error: { code: "capabilities.invalid_version" } });
    expect(capabilitiesDomain.create({ ...input, trust: { ...input.trust, evidence: [] } })).toMatchObject({ ok: false, error: { code: "capabilities.invalid_trust" } });
  });
});
