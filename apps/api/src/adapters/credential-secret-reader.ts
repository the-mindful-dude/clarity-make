import { SECRET_PREFIX } from "@neuron/shared";
import {
  createNodeLegacySecretDecryptor,
  createNodeSecretEncryptionAdapter,
  createEnvironmentSecretEncryptionKeyProvider,
  parseSecretCiphertextEnvelope,
  serializeSecretCiphertextEnvelope,
  type LegacySecretDecryptor,
  type SecretEncryptionPort,
} from "@repo/application/api";
import {
  createLegacyVaultSecretEncryptionContext,
  createLegacyWorkflowDeploymentSecretEncryptionContext,
} from "@repo/application/server";

export interface CredentialSecretReader {
  encryptVaultSecret(value: string, userId: string, secretId: string): Promise<string>;
  encryptDeploymentSecret(value: string, userId: string, deploymentId: string): Promise<string>;
  decryptVaultSecret(value: string, userId: string, secretId: string): Promise<string>;
  decryptDeploymentSecret(value: string, userId: string, deploymentId: string): Promise<string>;
  close(): void;
}

export interface CredentialSecretReaderOptions {
  readonly encryption: SecretEncryptionPort | null;
  readonly legacy: LegacySecretDecryptor;
  readonly close?: () => void;
}

/**
 * Reads historical and versioned persisted formats and writes v1 envelopes.
 * Versioned envelopes are always preferred; malformed JSON-shaped values fail
 * closed and are never passed to the legacy decoder. Controllers gate v1 writes
 * until every deployed reader supports this format.
 */
export function createCredentialSecretReader(
  options: CredentialSecretReaderOptions
): CredentialSecretReader {
  async function decrypt(
    value: string,
    context: ReturnType<typeof createLegacyVaultSecretEncryptionContext>
  ): Promise<string> {
    const envelope = parseSecretCiphertextEnvelope(value);
    if (envelope) {
      if (!options.encryption) throw new Error("Versioned credential decryption is unavailable.");
      const result = await options.encryption.decrypt({ envelope, context });
      if (!result.ok) throw new Error("Credential decryption failed.");
      return result.value;
    }

    // JSON-looking values may be malformed or unsupported future envelopes.
    // Never downgrade them to the historical IV:tag:hex decoder.
    if (typeof value !== "string" || value.trimStart().startsWith("{")) {
      throw new Error("Credential ciphertext is malformed or unsupported.");
    }

    const result = await options.legacy.decrypt(value);
    if (!result.ok) throw new Error("Credential decryption failed.");
    return result.value;
  }

  async function encrypt(value: string, context: ReturnType<typeof createLegacyVaultSecretEncryptionContext>): Promise<string> {
    if (!options.encryption) throw new Error("Versioned credential encryption is unavailable.");
    const result = await options.encryption.encrypt({plaintext:value, context});
    if (!result.ok) throw new Error("Credential encryption failed.");
    return serializeSecretCiphertextEnvelope(result.value);
  }

  return {
    encryptVaultSecret(value, userId, secretId) {
      return encrypt(value, createLegacyVaultSecretEncryptionContext(userId, secretId));
    },
    encryptDeploymentSecret(value, userId, deploymentId) {
      return encrypt(value, createLegacyWorkflowDeploymentSecretEncryptionContext(userId, deploymentId));
    },
    decryptVaultSecret(value, userId, secretId) {
      // Prefixed Neuron credentials are already opaque bearer values, not AES-GCM ciphertext.
      // Preserve their historical runtime semantics and never feed them to a decryptor.
      if (value.startsWith(SECRET_PREFIX)) return Promise.resolve(value);
      return decrypt(value, createLegacyVaultSecretEncryptionContext(userId, secretId));
    },
    decryptDeploymentSecret(value, userId, deploymentId) {
      return decrypt(
        value,
        createLegacyWorkflowDeploymentSecretEncryptionContext(userId, deploymentId)
      );
    },
    close() {
      options.close?.();
    }
  };
}

/**
 * API-process composition. Key material is supplied through deployment
 * environment injection; no database row or request can select key material.
 */
export function createEnvironmentCredentialSecretReader(
  configuration: {
    readonly keyringJson?: string;
    readonly legacyKeyHex?: string;
  }
): CredentialSecretReader {
  const keyring = configuration.keyringJson
    ? createEnvironmentSecretEncryptionKeyProvider(configuration.keyringJson)
    : null;
  const encryption = keyring ? createNodeSecretEncryptionAdapter(keyring) : null;
  const legacy = createNodeLegacySecretDecryptor({
    async getLegacyKey(): Promise<Uint8Array> {
      const encoded = configuration.legacyKeyHex;
      if (typeof encoded !== "string" || !/^[0-9a-fA-F]{64}$/.test(encoded)) {
        throw new Error("Legacy credential key is unavailable.");
      }
      return new Uint8Array(Buffer.from(encoded, "hex"));
    }
  });
  return createCredentialSecretReader({
    encryption,
    legacy,
    close: () => keyring?.close()
  });
}
