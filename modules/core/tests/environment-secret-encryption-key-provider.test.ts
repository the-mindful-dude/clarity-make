import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { createEnvironmentSecretEncryptionKeyProvider } from "../src/adapters/environment-secret-encryption-key-provider.js";
import { createNodeSecretEncryptionAdapter } from "../src/adapters/node-secret-encryption.js";

function key(): string {
  return randomBytes(32).toString("base64url");
}

describe("environment secret encryption key provider", () => {
  const providers: Array<ReturnType<typeof createEnvironmentSecretEncryptionKeyProvider>> = [];
  afterEach(() => {
    for (const provider of providers.splice(0)) provider.close();
  });

  it("serves active and historical keys as independent byte copies", async () => {
    const active = key();
    const historical = key();
    const provider = createEnvironmentSecretEncryptionKeyProvider(JSON.stringify({
      activeKeyId: "key-2026-12",
      keys: { "key-2026-12": active, "key-2026-09": historical }
    }));
    providers.push(provider);

    expect(provider.activeKeyId).toBe("key-2026-12");
    const current = await provider.getActiveKey();
    expect(current.keyId).toBe("key-2026-12");
    expect(Buffer.from(current.material).toString("base64url")).toBe(active);
    expect(Buffer.from((await provider.getKey("key-2026-09"))!).toString("base64url")).toBe(historical);
    expect(await provider.getKey("unknown")).toBeNull();

    current.material.fill(0);
    expect(Buffer.from((await provider.getKey("key-2026-12"))!).toString("base64url")).toBe(active);
  });

  it("closes the provider and rejects subsequent key access", async () => {
    const provider = createEnvironmentSecretEncryptionKeyProvider(JSON.stringify({
      activeKeyId: "active",
      keys: { active: key(), old: key() }
    }));
    const active = await provider.getActiveKey();
    provider.close();
    provider.close();

    expect(await provider.getKey("old")).toBeNull();
    await expect(provider.getActiveKey()).rejects.toThrow(/closed/);
    // Returned copies are caller-owned; provider shutdown does not mutate them.
    expect(active.material.byteLength).toBe(32);
  });

  it("rejects malformed JSON, missing active keys and malformed key material", () => {
    expect(() => createEnvironmentSecretEncryptionKeyProvider("{")).toThrow(/valid JSON/);
    expect(() => createEnvironmentSecretEncryptionKeyProvider(JSON.stringify({
      activeKeyId: "missing", keys: { other: key() }
    }))).toThrow(/active encryption key is missing/);
    expect(() => createEnvironmentSecretEncryptionKeyProvider(JSON.stringify({
      activeKeyId: "active", keys: { active: "not-a-key" }
    }))).toThrow(/invalid key encoding/);
  });

  it("rejects non-canonical and invalid key identifiers", () => {
    expect(() => createEnvironmentSecretEncryptionKeyProvider(JSON.stringify({
      activeKeyId: "active", keys: { active: `${key()}=` }
    }))).toThrow(/invalid key encoding/);
    expect(() => createEnvironmentSecretEncryptionKeyProvider(JSON.stringify({
      activeKeyId: "bad key", keys: { "bad key": key() }
    }))).toThrow(/configuration is invalid/);
  });
  it("bounds serialized keyring size and historical key count", () => {
    expect(() => createEnvironmentSecretEncryptionKeyProvider(" ".repeat(16_385))).toThrow(/exceeds the supported size/);
    const keys = Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`key-${index}`, key()]));
    expect(() => createEnvironmentSecretEncryptionKeyProvider(JSON.stringify({
      activeKeyId: "key-0",
      keys
    }))).toThrow(/must contain named historical and active keys/);
  });

  it("decrypts historical ciphertext and rewraps it under the newly active key", async () => {
    const oldKey = key();
    const newKey = key();
    const context = {
      purpose: "invitation-delivery",
      tenantId: "tenant-rotation",
      resourceType: "organization-invitation",
      resourceId: "invitation-42",
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    };

    const oldProvider = createEnvironmentSecretEncryptionKeyProvider(JSON.stringify({
      activeKeyId: "old-key",
      keys: { "old-key": oldKey }
    }));
    const oldEncryption = createNodeSecretEncryptionAdapter(oldProvider);
    const encrypted = await oldEncryption.encrypt({ plaintext: "opaque invitation token", context });
    expect(encrypted.ok).toBe(true);
    oldProvider.close();

    const rotatedProvider = createEnvironmentSecretEncryptionKeyProvider(JSON.stringify({
      activeKeyId: "new-key",
      keys: { "new-key": newKey, "old-key": oldKey }
    }));
    providers.push(rotatedProvider);
    const rotatedEncryption = createNodeSecretEncryptionAdapter(rotatedProvider);
    const decrypted = await rotatedEncryption.decrypt({ envelope: encrypted.ok ? encrypted.value : ({} as never), context });
    expect(decrypted).toEqual({ ok: true, value: "opaque invitation token" });

    const rewrapped = await rotatedEncryption.rewrap({ envelope: encrypted.ok ? encrypted.value : ({} as never), context });
    expect(rewrapped.ok).toBe(true);
    if (!rewrapped.ok) return;
    expect(rewrapped.value.keyId).toBe("new-key");
    expect(await rotatedEncryption.decrypt({ envelope: rewrapped.value, context })).toEqual({
      ok: true, value: "opaque invitation token"
    });
  });

});
