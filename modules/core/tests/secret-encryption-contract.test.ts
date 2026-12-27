import { describe, expect, it } from "vitest";
import {
  createSecretEncryptionAad,
  parseSecretCiphertextEnvelope,
  serializeSecretCiphertextEnvelope,
  secretEncryptionPort,
  type SecretCiphertextMetadata,
  type SecretEncryptionContext,
  type SecretEncryptionPort
} from "../src/client.js";
import { createPortRegistry } from "../src/server.js";

const context: SecretEncryptionContext = {
  purpose: "invitation-delivery-token",
  tenantId: "organization-123",
  resourceType: "organization-invitation",
  resourceId: "invitation-456",
  expiresAt: "2026-12-25T12:00:00.000Z"
};
const metadata: SecretCiphertextMetadata = {
  formatVersion: 1,
  algorithm: "AES-256-GCM",
  keyId: "invitation-key-2026-01"
};

describe("secret encryption contract", () => {
  it("produces deterministic, versioned associated data", () => {
    expect(createSecretEncryptionAad(context, metadata)).toBe(
      createSecretEncryptionAad({ ...context }, { ...metadata })
    );
    expect(createSecretEncryptionAad(context, metadata)).toBe(JSON.stringify([
      "clarity.secret-encryption-aad.v1",
      1,
      "AES-256-GCM",
      "invitation-key-2026-01",
      "invitation-delivery-token",
      "organization-123",
      "organization-invitation",
      "invitation-456",
      "2026-12-25T12:00:00.000Z"
    ]));
  });

  it("authenticates an explicit no-expiry marker for long-lived credentials", () => {
    const permanent = { ...context, expiresAt: null };
    const aad = createSecretEncryptionAad(permanent, metadata);
    expect(aad).toContain("\\u0022clarity.secret-encryption-aad.v1\\u0022");
    expect(aad).not.toBe(createSecretEncryptionAad(context, metadata));
    expect(() => createSecretEncryptionAad({ ...context, expiresAt: "" }, metadata)).toThrow(TypeError);
  });

  it("binds tenant, purpose, resource identity, expiry, algorithm, and key ID independently", () => {
    const baseline = createSecretEncryptionAad(context, metadata);
    const contextVariants: SecretEncryptionContext[] = [
      { ...context, purpose: "other-purpose" },
      { ...context, tenantId: "organization-789" },
      { ...context, resourceType: "workspace-invitation" },
      { ...context, resourceId: "invitation-789" },
      { ...context, expiresAt: "2026-12-26T12:00:00.000Z" }
    ];
    for (const variant of contextVariants) {
      expect(createSecretEncryptionAad(variant, metadata)).not.toBe(baseline);
    }
    expect(createSecretEncryptionAad(context, { ...metadata, algorithm: "other-algorithm" })).not.toBe(baseline);
    expect(createSecretEncryptionAad(context, { ...metadata, keyId: "invitation-key-2026-02" })).not.toBe(baseline);
  });

  it.each([
    { ...context, purpose: "" },
    { ...context, tenantId: " organization-123" },
    { ...context, resourceType: " " },
    { ...context, resourceId: "invitation-456 " },
    { ...context, expiresAt: "2026-12-25" },
    { ...context, expiresAt: "not-a-date" }
  ])("rejects invalid or non-canonical context values", invalid => {
    expect(() => createSecretEncryptionAad(invalid, metadata)).toThrow(TypeError);
  });

  it.each([
    { ...metadata, algorithm: "" },
    { ...metadata, algorithm: " AES-256-GCM" },
    { ...metadata, keyId: "" },
    { ...metadata, keyId: " invitation-key" },
    { ...metadata, formatVersion: 2 }
  ])("rejects unsupported or malformed ciphertext metadata", invalid => {
    expect(() => createSecretEncryptionAad(context, invalid as SecretCiphertextMetadata)).toThrow(TypeError);
  });


  it("round-trips persisted envelopes and rejects malformed or oversized records", () => {
    const envelope = {
      formatVersion: 1 as const,
      algorithm: "AES-256-GCM",
      keyId: "key-v1",
      nonce: Buffer.alloc(12, 1).toString("base64url"),
      authenticationTag: Buffer.alloc(16, 2).toString("base64url"),
      ciphertext: Buffer.from("credential").toString("base64url")
    };
    const serialized = serializeSecretCiphertextEnvelope(envelope);
    expect(parseSecretCiphertextEnvelope(serialized)).toEqual(envelope);
    expect(parseSecretCiphertextEnvelope("not-json")).toBeNull();
    expect(parseSecretCiphertextEnvelope(JSON.stringify({ ...envelope, extra: true }))).toBeNull();
    expect(parseSecretCiphertextEnvelope(JSON.stringify({ ...envelope, nonce: "AAAAAAAAAAAAAAAB" }))).toBeNull();
    expect(parseSecretCiphertextEnvelope("x".repeat(1_048_577))).toBeNull();
    expect(() => serializeSecretCiphertextEnvelope({ ...envelope, keyId: " bad" })).toThrow(TypeError);
  });

  it("exposes a typed port token for server-side provider registration", () => {
    const provider: SecretEncryptionPort = {
      encrypt: async () => ({ ok: false, error: { code: "NOT_CONFIGURED", message: "Unavailable", retryable: false } }),
      decrypt: async () => ({ ok: false, error: { code: "NOT_CONFIGURED", message: "Unavailable", retryable: false } }),
      rewrap: async () => ({ ok: false, error: { code: "NOT_CONFIGURED", message: "Unavailable", retryable: false } })
    };
    const registry = createPortRegistry();
    registry.provide(secretEncryptionPort, provider);
    expect(registry.resolve(secretEncryptionPort)).toBe(provider);
  });
});
