import { describe, expect, it } from "vitest";
import {
  createSecretEncryptionContextAad,
  secretEncryptionPort,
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

describe("secret encryption contract", () => {
  it("produces deterministic, versioned associated data", () => {
    expect(createSecretEncryptionContextAad(context)).toBe(
      createSecretEncryptionContextAad({ ...context })
    );
    expect(createSecretEncryptionContextAad(context)).toBe(JSON.stringify([
      "clarity.secret-encryption-context.v1",
      "invitation-delivery-token",
      "organization-123",
      "organization-invitation",
      "invitation-456",
      "2026-12-25T12:00:00.000Z"
    ]));
  });

  it("binds tenant, purpose, resource identity, and expiry independently", () => {
    const baseline = createSecretEncryptionContextAad(context);
    const variants: SecretEncryptionContext[] = [
      { ...context, purpose: "other-purpose" },
      { ...context, tenantId: "organization-789" },
      { ...context, resourceType: "workspace-invitation" },
      { ...context, resourceId: "invitation-789" },
      { ...context, expiresAt: "2026-12-26T12:00:00.000Z" }
    ];
    for (const variant of variants) {
      expect(createSecretEncryptionContextAad(variant)).not.toBe(baseline);
    }
  });

  it.each([
    { ...context, purpose: "" },
    { ...context, tenantId: " organization-123" },
    { ...context, resourceType: " " },
    { ...context, resourceId: "invitation-456 " },
    { ...context, expiresAt: "2026-12-25" },
    { ...context, expiresAt: "not-a-date" }
  ])("rejects invalid or non-canonical context values", invalid => {
    expect(() => createSecretEncryptionContextAad(invalid)).toThrow(TypeError);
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
