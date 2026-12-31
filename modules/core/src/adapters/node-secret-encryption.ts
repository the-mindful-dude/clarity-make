import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import {
  createSecretEncryptionAad,
  type SecretCiphertextEnvelope,
  type SecretEncryptionPort
} from "../ports/secret-encryption.js";

const ALGORITHM = "AES-256-GCM";
const NODE_CIPHER_ALGORITHM: "aes-256-gcm" = "aes-256-gcm";
const NONCE_BYTES = 12;
const AUTHENTICATION_TAG_BYTES = 16;

export interface SecretEncryptionKey {
  readonly keyId: string;
  /** Raw 256-bit key material supplied by a KMS/HSM-backed key provider. */
  readonly material: Uint8Array;
}

/**
 * Key lifecycle boundary. Implementations should fetch active and historical
 * key material from a managed KMS/HSM and must not persist it in application DB.
 */
export interface SecretEncryptionKeyProvider {
  getActiveKey(): Promise<SecretEncryptionKey>;
  getKey(keyId: string): Promise<Uint8Array | null>;
}

const KEY_UNAVAILABLE: ApplicationError = {
  code: "SECRET_ENCRYPTION_KEY_UNAVAILABLE",
  message: "The configured encryption key is unavailable.",
  retryable: true
};
const ENCRYPTION_FAILED: ApplicationError = {
  code: "SECRET_ENCRYPTION_FAILED",
  message: "The secret could not be encrypted.",
  retryable: false
};
const CONTEXT_EXPIRED: ApplicationError = {
  code: "SECRET_ENCRYPTION_CONTEXT_EXPIRED",
  message: "The encrypted secret context has expired.",
  retryable: false
};
const DECRYPTION_FAILED: ApplicationError = {
  code: "SECRET_DECRYPTION_FAILED",
  message: "The secret ciphertext is invalid, unsupported, or cannot be authenticated.",
  retryable: false
};

function isCanonicalBase64Url(value: unknown, allowEmpty = false): value is string {
  if (typeof value !== "string" || (!allowEmpty && value.length === 0) ||
    !/^[A-Za-z0-9_-]*$/.test(value)) return false;
  return Buffer.from(value, "base64url").toString("base64url") === value;
}

function isContextUnexpired(context: { readonly expiresAt: string | null }, now: () => Date): boolean {
  if (context.expiresAt === null) return true;
  try {
    const currentTime = now().getTime();
    const expiry = Date.parse(context.expiresAt);
    return Number.isFinite(currentTime) && Number.isFinite(expiry) && expiry > currentTime;
  } catch {
    return false;
  }
}

function copyKey(material: Uint8Array): Buffer | null {
  if (!(material instanceof Uint8Array) || material.byteLength !== 32) return null;
  return Buffer.from(material);
}

function isSupportedEnvelope(envelope: SecretCiphertextEnvelope): boolean {
  return !!envelope &&
    envelope.formatVersion === 1 &&
    envelope.algorithm === ALGORITHM &&
    typeof envelope.keyId === "string" &&
    typeof envelope.nonce === "string" &&
    typeof envelope.authenticationTag === "string" &&
    typeof envelope.ciphertext === "string" &&
    isCanonicalBase64Url(envelope.nonce) &&
    Buffer.from(envelope.nonce, "base64url").byteLength === NONCE_BYTES &&
    isCanonicalBase64Url(envelope.authenticationTag) &&
    Buffer.from(envelope.authenticationTag, "base64url").byteLength === AUTHENTICATION_TAG_BYTES &&
    isCanonicalBase64Url(envelope.ciphertext, true);
}

/** Clock dependency is injectable so expiry behavior can be tested deterministically. */
export interface NodeSecretEncryptionAdapterOptions {
  readonly now?: () => Date;
}

/**
 * Node.js AES-256-GCM implementation of SecretEncryptionPort.
 *
 * The adapter deliberately accepts a key provider instead of reading a static
 * environment variable. Production deployments should back that provider with
 * a managed KMS/HSM, retain historical keys for decryption, and grant the
 * application only the minimum encrypt/decrypt permissions it requires.
 */
export function createNodeSecretEncryptionAdapter(
  keyProvider: SecretEncryptionKeyProvider,
  options: NodeSecretEncryptionAdapterOptions = {}
): SecretEncryptionPort {
  const now = options.now ?? (() => new Date());
  const adapter: SecretEncryptionPort = {
    async encrypt(input): Promise<Result<SecretCiphertextEnvelope>> {
      let key: Buffer | null = null;
      try {
        if (typeof input.plaintext !== "string") return failure(ENCRYPTION_FAILED);
        const active = await keyProvider.getActiveKey();
        if (!active || typeof active.keyId !== "string" || active.keyId.length === 0 || active.keyId.trim() !== active.keyId) return failure(KEY_UNAVAILABLE);
        key = copyKey(active.material);
        active.material.fill(0);
        if (!key) return failure(KEY_UNAVAILABLE);

        const metadata = {
          formatVersion: 1 as const,
          algorithm: ALGORITHM,
          keyId: active.keyId
        };
        const aad = Buffer.from(createSecretEncryptionAad(input.context, metadata), "utf8");
        if (!isContextUnexpired(input.context, now)) return failure(CONTEXT_EXPIRED);
        const nonce = randomBytes(NONCE_BYTES);
        const cipher = createCipheriv(NODE_CIPHER_ALGORITHM, key, nonce, {
          authTagLength: AUTHENTICATION_TAG_BYTES
        });
        cipher.setAAD(aad);
        const ciphertext = Buffer.concat([
          cipher.update(input.plaintext, "utf8"),
          cipher.final()
        ]);
        return success({
          ...metadata,
          nonce: nonce.toString("base64url"),
          authenticationTag: cipher.getAuthTag().toString("base64url"),
          ciphertext: ciphertext.toString("base64url")
        });
      } catch {
        return failure(ENCRYPTION_FAILED);
      } finally {
        key?.fill(0);
      }
    },

    async decrypt(input): Promise<Result<string>> {
      let key: Buffer | null = null;
      try {
        const envelope = input.envelope;
        if (!isSupportedEnvelope(envelope)) return failure(DECRYPTION_FAILED);
        const aad = Buffer.from(createSecretEncryptionAad(input.context, {
          formatVersion: envelope.formatVersion,
          algorithm: envelope.algorithm,
          keyId: envelope.keyId
        }), "utf8");
        if (!isContextUnexpired(input.context, now)) return failure(CONTEXT_EXPIRED);
        const material = await keyProvider.getKey(envelope.keyId);
        if (!material) return failure(DECRYPTION_FAILED);
        try {
          key = copyKey(material);
        } finally {
          material.fill(0);
        }
        if (!key) return failure(DECRYPTION_FAILED);

        const decipher = createDecipheriv(
          NODE_CIPHER_ALGORITHM,
          key,
          Buffer.from(envelope.nonce, "base64url"),
          { authTagLength: AUTHENTICATION_TAG_BYTES }
        );
        decipher.setAAD(aad);
        decipher.setAuthTag(Buffer.from(envelope.authenticationTag, "base64url"));
        const plaintext = Buffer.concat([
          decipher.update(Buffer.from(envelope.ciphertext, "base64url")),
          decipher.final()
        ]);
        return success(plaintext.toString("utf8"));
      } catch {
        // Do not reveal whether key lookup, context validation, or tag checking failed.
        return failure(DECRYPTION_FAILED);
      } finally {
        key?.fill(0);
      }
    },

    async rewrap(input): Promise<Result<SecretCiphertextEnvelope>> {
      const plaintext = await adapter.decrypt(input);
      if (!plaintext.ok) return failure(plaintext.error);
      return adapter.encrypt({ plaintext: plaintext.value, context: input.context });
    }
  };
  return adapter;
}
