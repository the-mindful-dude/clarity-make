import {describe, expect, it, vi} from "vitest";
import { SECRET_PREFIX } from "@neuron/shared";
import {success, type SecretEncryptionPort} from "@repo/application/api";
import type {LegacySecretDecryptor} from "@repo/application/api";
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
  it("encrypts new vault values into serialized v1 envelopes with stable context", async () => {
    const encrypt = vi.fn(async () => success(envelope));
    const encryption = {encrypt} as unknown as SecretEncryptionPort;
    const legacy = {decrypt: vi.fn()} as unknown as LegacySecretDecryptor;
    const reader = createCredentialSecretReader({encryption, legacy});

    await expect(reader.encryptVaultSecret("new-vault-secret", "tenant-1", "secret-new"))
      .resolves.toBe(JSON.stringify(envelope));
    expect(encrypt).toHaveBeenCalledWith({
      plaintext: "new-vault-secret",
      context: {
        purpose: "vault-secret",
        tenantId: "tenant-1",
        resourceType: "vault-secret",
        resourceId: "secret-new",
        expiresAt: null
      }
    });
  });

  it("encrypts new deployment keys with deployment-specific authenticated context", async () => {
    const encrypt = vi.fn(async () => success(envelope));
    const encryption = {encrypt} as unknown as SecretEncryptionPort;
    const legacy = {decrypt: vi.fn()} as unknown as LegacySecretDecryptor;
    const reader = createCredentialSecretReader({encryption, legacy});

    await expect(reader.encryptDeploymentSecret("deployment-key", "tenant-2", "deployment-new"))
      .resolves.toBe(JSON.stringify(envelope));
    expect(encrypt).toHaveBeenCalledWith({
      plaintext: "deployment-key",
      context: {
        purpose: "workflow-deployment-secret",
        tenantId: "tenant-2",
        resourceType: "workflow-deployment",
        resourceId: "deployment-new",
        expiresAt: null
      }
    });
  });

  it("refuses new credential writes when the versioned keyring is unavailable", async () => {
    const legacy = {decrypt: vi.fn()} as unknown as LegacySecretDecryptor;
    const reader = createCredentialSecretReader({encryption: null, legacy});

    await expect(reader.encryptVaultSecret("secret", "tenant-1", "secret-1"))
      .rejects.toThrow("Versioned credential encryption is unavailable.");
    await expect(reader.encryptDeploymentSecret("secret", "tenant-1", "deployment-1"))
      .rejects.toThrow("Versioned credential encryption is unavailable.");
  });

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

  it("binds deployed credentials to the deployment-specific purpose and row identity", async () => {
    const decrypt = vi.fn(async () => success("deployment-secret"));
    const encryption = {decrypt} as unknown as SecretEncryptionPort;
    const legacy = {decrypt: vi.fn()} as unknown as LegacySecretDecryptor;
    const reader = createCredentialSecretReader({encryption, legacy});

    await expect(
      reader.decryptDeploymentSecret(JSON.stringify(envelope), "tenant-2", "deployment-9")
    ).resolves.toBe("deployment-secret");
    expect(decrypt).toHaveBeenCalledWith({
      envelope,
      context: {
        purpose: "workflow-deployment-secret",
        tenantId: "tenant-2",
        resourceType: "workflow-deployment",
        resourceId: "deployment-9",
        expiresAt: null
      }
    });
    expect(legacy.decrypt).not.toHaveBeenCalled();
  });

  it("does not fall back when a supported envelope fails authenticated decryption", async () => {
    const encryption = {
      decrypt: vi.fn(async () => ({ok: false, error: {
        code: "SECRET_DECRYPTION_FAILED", message: "failed", retryable: false
      }}))
    } as unknown as SecretEncryptionPort;
    const legacy = {decrypt: vi.fn()} as unknown as LegacySecretDecryptor;
    const reader = createCredentialSecretReader({encryption, legacy});

    await expect(
      reader.decryptVaultSecret(JSON.stringify(envelope), "tenant-1", "secret-1")
    ).rejects.toThrow("Credential decryption failed.");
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

  it("preserves prefixed opaque vault credentials without decrypting them", async () => {
    const legacy = {decrypt: vi.fn()} as unknown as LegacySecretDecryptor;
    const encryption = {decrypt: vi.fn()} as unknown as SecretEncryptionPort;
    const reader = createCredentialSecretReader({encryption, legacy});

    await expect(
      reader.decryptVaultSecret(`${SECRET_PREFIX}opaque-token`, "tenant-1", "secret-opaque")
    ).resolves.toBe("nrn_live_opaque-token");
    expect(legacy.decrypt).not.toHaveBeenCalled();
    expect(encryption.decrypt).not.toHaveBeenCalled();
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
