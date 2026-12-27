import { describe, expect, it } from "vitest";
import {
  createNodeSecretEncryptionAdapter,
  type SecretEncryptionKeyProvider
} from "../src/server.js";
import type {
  SecretCiphertextEnvelope,
  SecretEncryptionContext
} from "../src/client.js";

const context: SecretEncryptionContext = {
  purpose: "invitation-delivery-token",
  tenantId: "organization-123",
  resourceType: "organization-invitation",
  resourceId: "invitation-456",
  expiresAt: "2027-12-25T12:00:00.000Z"
};

function key(value: number): Uint8Array {
  return new Uint8Array(32).fill(value);
}

function createKeyProvider(): SecretEncryptionKeyProvider & {
  activate(keyId: string, material: Uint8Array): void;
  remove(keyId: string): void;
} {
  const keys = new Map<string, Uint8Array>();
  let activeKeyId = "key-v1";
  keys.set(activeKeyId, key(1));
  return {
    activate(keyId, material) {
      keys.set(keyId, material);
      activeKeyId = keyId;
    },
    remove(keyId) {
      keys.delete(keyId);
    },
    async getActiveKey() {
      const material = keys.get(activeKeyId);
      if (!material) throw new Error("active key missing");
      return { keyId: activeKeyId, material: new Uint8Array(material) };
    },
    async getKey(keyId) {
      const material = keys.get(keyId);\n      return material ? new Uint8Array(material) : null;
    }
  };
}

describe("Node secret encryption adapter", () => {
  it("encrypts and decrypts using authenticated context and AES-256-GCM", async () => {
    const provider = createKeyProvider();
    const adapter = createNodeSecretEncryptionAdapter(provider);
    const encrypted = await adapter.encrypt({ plaintext: "bearer-token-value", context });
    expect(encrypted.ok).toBe(true);
    if (!encrypted.ok) return;
    expect(encrypted.value.algorithm).toBe("AES-256-GCM");
    expect(encrypted.value.formatVersion).toBe(1);
    expect(encrypted.value.keyId).toBe("key-v1");
    expect(encrypted.value.ciphertext).not.toContain("bearer-token-value");
    await expect(adapter.decrypt({ envelope: encrypted.value, context }))
      .resolves.toEqual({ ok: true, value: "bearer-token-value" });
  });

  it("zeroizes caller-owned key copies returned by the provider", async () => {
    const activeCopy = key(8);
    const decryptCopy = key(8);
    const provider: SecretEncryptionKeyProvider = {
      async getActiveKey() { return {keyId:"copy-key",material:activeCopy}; },
      async getKey() { return decryptCopy; }
    };
    const adapter = createNodeSecretEncryptionAdapter(provider);
    const encrypted = await adapter.encrypt({plaintext:"copy-check",context});
    expect(encrypted.ok).toBe(true);
    expect(activeCopy.every(value => value === 0)).toBe(true);
    if (!encrypted.ok) return;
    await expect(adapter.decrypt({envelope:encrypted.value,context}))
      .resolves.toEqual({ok:true,value:"copy-check"});
    expect(decryptCopy.every(value => value === 0)).toBe(true);
  });

  it("uses a fresh nonce for each encryption", async () => {
    const adapter = createNodeSecretEncryptionAdapter(createKeyProvider());
    const [first, second] = await Promise.all([
      adapter.encrypt({ plaintext: "same-secret", context }),
      adapter.encrypt({ plaintext: "same-secret", context })
    ]);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.value.nonce).not.toBe(second.value.nonce);
    expect(first.value.ciphertext).not.toBe(second.value.ciphertext);
    await expect(adapter.decrypt({ envelope: first.value, context }))
      .resolves.toEqual({ ok: true, value: "same-secret" });
    await expect(adapter.decrypt({ envelope: second.value, context }))
      .resolves.toEqual({ ok: true, value: "same-secret" });
  });

  it("rejects changes to tenant, resource, purpose, and expiry context", async () => {
    const adapter = createNodeSecretEncryptionAdapter(createKeyProvider(), {
      now: () => new Date("2026-01-01T00:00:00.000Z")
    });
    const encrypted = await adapter.encrypt({ plaintext: "secret", context });
    expect(encrypted.ok).toBe(true);
    if (!encrypted.ok) return;
    const variants: SecretEncryptionContext[] = [
      { ...context, tenantId: "organization-other" },
      { ...context, resourceType: "workspace-invitation" },
      { ...context, resourceId: "invitation-other" },
      { ...context, purpose: "different-purpose" },
      { ...context, expiresAt: "2026-12-26T12:00:00.000Z" }
    ];
    for (const variant of variants) {
      await expect(adapter.decrypt({ envelope: encrypted.value, context: variant }))
        .resolves.toMatchObject({ ok: false, error: { code: "SECRET_DECRYPTION_FAILED" } });
    }
  });

  it("rejects tampered ciphertext, nonce, tag, algorithm, key ID, and version", async () => {
    const adapter = createNodeSecretEncryptionAdapter(createKeyProvider());
    const encrypted = await adapter.encrypt({ plaintext: "secret", context });
    expect(encrypted.ok).toBe(true);
    if (!encrypted.ok) return;
    const original = encrypted.value;
    const variants: SecretCiphertextEnvelope[] = [
      { ...original, ciphertext: (original.ciphertext[0] === "A" ? "B" : "A") + original.ciphertext.slice(1) },
      { ...original, nonce: Buffer.alloc(12, 7).toString("base64url") },
      { ...original, authenticationTag: Buffer.alloc(16, 7).toString("base64url") },
      { ...original, algorithm: "AES-256-CBC" },
      { ...original, keyId: "unknown-key" },
      { ...original, formatVersion: 2 as unknown as 1 }
    ];
    for (const envelope of variants) {
      await expect(adapter.decrypt({ envelope, context }))
        .resolves.toMatchObject({ ok: false });
    }
  });

  it("rewraps historical ciphertext under the active key without changing context", async () => {
    const provider = createKeyProvider();
    const adapter = createNodeSecretEncryptionAdapter(provider);
    const original = await adapter.encrypt({ plaintext: "recoverable-token", context });
    expect(original.ok).toBe(true);
    if (!original.ok) return;

    provider.activate("key-v2", key(2));
    const rewrapped = await adapter.rewrap({ envelope: original.value, context });
    expect(rewrapped.ok).toBe(true);
    if (!rewrapped.ok) return;
    expect(rewrapped.value.keyId).toBe("key-v2");
    expect(rewrapped.value.nonce).not.toBe(original.value.nonce);
    await expect(adapter.decrypt({ envelope: rewrapped.value, context }))
      .resolves.toEqual({ ok: true, value: "recoverable-token" });
    await expect(adapter.decrypt({ envelope: original.value, context }))
      .resolves.toEqual({ ok: true, value: "recoverable-token" });
  });

  it("fails closed when historical key material is unavailable", async () => {
    const provider = createKeyProvider();
    const adapter = createNodeSecretEncryptionAdapter(provider);
    const encrypted = await adapter.encrypt({ plaintext: "secret", context });
    expect(encrypted.ok).toBe(true);
    if (!encrypted.ok) return;
    provider.remove(encrypted.value.keyId);
    await expect(adapter.decrypt({ envelope: encrypted.value, context }))
      .resolves.toMatchObject({ ok: false, error: { code: "SECRET_DECRYPTION_FAILED" } });
  });

  it("rejects malformed envelopes and non-256-bit key material", async () => {
    const provider = createKeyProvider();
    const adapter = createNodeSecretEncryptionAdapter(provider);
    const encrypted = await adapter.encrypt({ plaintext: "secret", context });
    expect(encrypted.ok).toBe(true);
    if (!encrypted.ok) return;
    const malformed = { ...encrypted.value, nonce: "not base64url!" };
    await expect(adapter.decrypt({ envelope: malformed, context }))
      .resolves.toMatchObject({ ok: false });
    provider.activate("bad-key", new Uint8Array(16));
    await expect(adapter.encrypt({ plaintext: "secret", context }))
      .resolves.toMatchObject({ ok: false, error: { code: "SECRET_ENCRYPTION_KEY_UNAVAILABLE" } });
  });

  it("refuses encryption, decryption, and rewrapping after the authenticated expiry", async () => {
    let currentTime = new Date("2026-12-18T12:00:00.000Z");
    const adapter = createNodeSecretEncryptionAdapter(createKeyProvider(), { now: () => currentTime });
    const expiringContext: SecretEncryptionContext = {
      ...context,
      expiresAt: "2026-12-25T12:00:00.000Z"
    };
    const encrypted = await adapter.encrypt({ plaintext: "short-lived-token", context: expiringContext });
    expect(encrypted.ok).toBe(true);
    if (!encrypted.ok) return;

    currentTime = new Date("2026-12-26T12:00:00.000Z");
    await expect(adapter.decrypt({ envelope: encrypted.value, context: expiringContext }))
      .resolves.toMatchObject({ ok: false, error: { code: "SECRET_ENCRYPTION_CONTEXT_EXPIRED", retryable: false } });
    await expect(adapter.rewrap({ envelope: encrypted.value, context: expiringContext }))
      .resolves.toMatchObject({ ok: false, error: { code: "SECRET_ENCRYPTION_CONTEXT_EXPIRED" } });
    await expect(adapter.encrypt({ plaintext: "late-token", context: expiringContext }))
      .resolves.toMatchObject({ ok: false, error: { code: "SECRET_ENCRYPTION_CONTEXT_EXPIRED" } });
  });


  it("encrypts, decrypts and rewraps permanent credentials with an authenticated null expiry", async () => {
    const provider = createKeyProvider();
    const adapter = createNodeSecretEncryptionAdapter(provider, {
      now: () => new Date(Number.NaN)
    });
    const permanentContext: SecretEncryptionContext = { ...context, expiresAt: null };
    const encrypted = await adapter.encrypt({ plaintext: "long-lived-deployment-token", context: permanentContext });
    expect(encrypted.ok).toBe(true);
    if (!encrypted.ok) return;
    await expect(adapter.decrypt({ envelope: encrypted.value, context: permanentContext }))
      .resolves.toEqual({ ok: true, value: "long-lived-deployment-token" });
    provider.activate("key-v2", key(2));
    const rewrapped = await adapter.rewrap({ envelope: encrypted.value, context: permanentContext });
    expect(rewrapped).toMatchObject({ ok: true, value: { keyId: "key-v2" } });
  });

  it("fails closed when the injected clock is invalid for expiring contexts", async () => {
    const adapter = createNodeSecretEncryptionAdapter(createKeyProvider(), { now: () => new Date(Number.NaN) });
    await expect(adapter.encrypt({ plaintext: "secret", context }))
      .resolves.toMatchObject({ ok: false, error: { code: "SECRET_ENCRYPTION_CONTEXT_EXPIRED" } });
  });

  it("supports empty plaintext without weakening authentication", async () => {
    const adapter = createNodeSecretEncryptionAdapter(createKeyProvider());
    const encrypted = await adapter.encrypt({ plaintext: "", context });
    expect(encrypted.ok).toBe(true);
    if (!encrypted.ok) return;
    await expect(adapter.decrypt({ envelope: encrypted.value, context }))
      .resolves.toEqual({ ok: true, value: "" });
  });
});
