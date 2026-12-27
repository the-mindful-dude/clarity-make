import {describe, expect, it, vi} from "vitest";
import {success, type SecretEncryptionPort} from "@repo/core/server";
import type {LegacySecretDecryptor} from "@repo/core/server";
import {createCredentialSecretReader} from "./credential-secret-reader.js";

const envelope = {
  formatVersion: 1 as const,
  algorithm: "AES-256-GCM",
  keyId: "key-v1",
  nonce: "AAAAAAAAAAAAAAAA",
  authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA",
  ciphertext: ""
};

describe("API dual-format credential reader", () => {
  it("decrypts a versioned vault envelope with its stable row context", async () => {
    const decrypt = vi.fn(async () => success("versioned-vault-secret"));
    const encryption = {decrypt} as unknown as SecretEncryptionPort;
    const legacy = {decrypt: vi.fn()} as unknown as LegacySecretDecryptor;
    const reader = createCredentialSecretReader({encryption, legacy});

    await expect(
      reader.decryptVaultSecret(JSON.stringify(envelope), "tenant-1", "secret-1")
    ).resolves.toBe("versioned-vault-secret");

    expect(decrypt).toHaveBeenCalledWith({
      envelope,
      context: {
        purpose: "vault-secret",
        tenantId: "tenant-1",
        resourceType: "vault-secret",
        resourceId: "secret-1",
        expiresAt: null
      }
    });
    expect(legacy.decrypt).not.toHaveBeenCalled();
  });

  it("decrypts historical ciphertext through the read-only compatibility port", async () => {
    const legacy = {decrypt: vi.fn(async () => success("legacy-secret"))} as unknown as LegacySecretDecryptor;
    const reader = createCredentialSecretReader({encryption: null, legacy});

    await expect(
      reader.decryptDeploymentSecret(
        "00112233445566778899aabb:00112233445566778899aabbccddeeff:",
        "tenant-2",
        "deployment-2"
      )
    ).resolves.toBe("legacy-secret");
    expect(legacy.decrypt).toHaveBeenCalledOnce();
  });

  it("never downgrades malformed JSON-shaped envelopes to legacy ciphertext", async () => {
    const legacy = {decrypt: vi.fn()} as unknown as LegacySecretDecryptor;
    const reader = createCredentialSecretReader({encryption: null, legacy});

    await expect(
      reader.decryptVaultSecret('{"formatVersion":2,"algorithm":"AES-256-GCM"}', "tenant-1", "secret-1")
    ).rejects.toThrow("Credential ciphertext is malformed or unsupported.");
    expect(legacy.decrypt).not.toHaveBeenCalled();
  });

  it("rejects a versioned envelope when its encryption provider is unavailable", async () => {
    const legacy = {decrypt: vi.fn()} as unknown as LegacySecretDecryptor;
    const reader = createCredentialSecretReader({encryption: null, legacy});

    await expect(
      reader.decryptVaultSecret(JSON.stringify(envelope), "tenant-1", "secret-1")
    ).rejects.toThrow("Versioned credential decryption is unavailable.");
    expect(legacy.decrypt).not.toHaveBeenCalled();
  });
});
