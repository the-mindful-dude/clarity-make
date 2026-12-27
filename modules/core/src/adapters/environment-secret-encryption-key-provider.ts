import type { SecretEncryptionKey, SecretEncryptionKeyProvider } from "./node-secret-encryption.js";

export interface EnvironmentSecretEncryptionKeyProvider extends SecretEncryptionKeyProvider {
  /** Non-secret identifier used by aggregate rotation-health queries. */
  readonly activeKeyId: string;
  /** Zeroizes in-memory key buffers. Call only after all encryption workers have stopped. */
  close(): void;
}

export interface EnvironmentSecretEncryptionKeyring {
  readonly activeKeyId: string;
  /** Canonical unpadded base64url-encoded 256-bit keys, indexed by opaque key ID. */
  readonly keys: Readonly<Record<string, string>>;
}

const KEY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_KEYRING_JSON_LENGTH = 16_384;
const MAX_KEY_COUNT = 64;

function decodeKey(value: unknown): Buffer {
  if (typeof value !== "string" || !BASE64URL_PATTERN.test(value)) {
    throw new TypeError("Encryption keyring contains an invalid key encoding.");
  }
  const decoded = Buffer.from(value, "base64url");
  if (decoded.byteLength !== 32 || decoded.toString("base64url") !== value) {
    decoded.fill(0);
    throw new TypeError("Encryption keyring keys must be canonical 256-bit base64url values.");
  }
  return decoded;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Builds an in-memory key provider from a secret-manager-injected keyring.
 * The JSON contains key material and must never be logged or persisted. Keep
 * historical entries until rotation health proves no live ciphertext needs them.
 */
export function createEnvironmentSecretEncryptionKeyProvider(
  serializedKeyring: string
): EnvironmentSecretEncryptionKeyProvider {
  if (typeof serializedKeyring !== "string" || serializedKeyring.length === 0 || serializedKeyring.length > MAX_KEYRING_JSON_LENGTH) {
    throw new TypeError("Secret encryption keyring configuration exceeds the supported size.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(serializedKeyring);
  } catch {
    throw new TypeError("Secret encryption keyring configuration is not valid JSON.");
  }

  if (!isRecord(parsed) || !isRecord(parsed.keys) ||
    typeof parsed.activeKeyId !== "string" || !KEY_ID_PATTERN.test(parsed.activeKeyId)) {
    throw new TypeError("Secret encryption keyring configuration is invalid.");
  }

  const entries = Object.entries(parsed.keys);
  if (entries.length === 0 || entries.length > MAX_KEY_COUNT || entries.some(([id]) => !KEY_ID_PATTERN.test(id))) {
    throw new TypeError("Secret encryption keyring must contain named historical and active keys.");
  }

  const keys = new Map<string, Buffer>();
  try {
    for (const [id, encoded] of entries) {
      if (keys.has(id)) throw new TypeError("Secret encryption keyring contains a duplicate key identifier.");
      keys.set(id, decodeKey(encoded));
    }
    const activeKeyId = parsed.activeKeyId;
    if (!keys.has(activeKeyId)) {
      throw new TypeError("The active encryption key is missing from the configured keyring.");
    }

    let closed = false;
    return {
      activeKeyId,
      async getActiveKey(): Promise<SecretEncryptionKey> {
        if (closed) throw new Error("Secret encryption key provider is closed.");
        const material = keys.get(activeKeyId);
        if (!material) throw new Error("Active encryption key is unavailable.");
        return { keyId: activeKeyId, material: new Uint8Array(material) };
      },
      async getKey(keyId: string): Promise<Uint8Array | null> {
        if (closed) return null;
        const material = keys.get(keyId);
        return material ? new Uint8Array(material) : null;
      },
      close(): void {
        if (closed) return;
        closed = true;
        for (const material of keys.values()) material.fill(0);
        keys.clear();
      }
    };
  } catch (error) {
    for (const material of keys.values()) material.fill(0);
    throw error;
  }
}
