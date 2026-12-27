import type { Result } from "../contracts/result.js";
import { createPortToken } from "./token.js";

/**
 * Stable identity and lifetime metadata authenticated with encrypted secret
 * material. Implementations must bind the canonical AAD returned below to the
 * ciphertext using an AEAD construction.
 */
export interface SecretEncryptionContext {
  readonly purpose: string;
  readonly tenantId: string;
  readonly resourceType: string;
  readonly resourceId: string;
  /** Canonical ISO-8601 UTC timestamp, or null for credentials with no defined expiry. Null is authenticated and never synthesized into a date. */
  readonly expiresAt: string | null;
}

export interface SecretCiphertextMetadata {
  readonly formatVersion: 1;
  readonly algorithm: string;
  /** Opaque, non-secret key identifier. It is authenticated as associated data. */
  readonly keyId: string;
}

/**
 * Versioned, serializable ciphertext metadata. Binary fields use canonical,
 * unpadded base64url encoding. Key material must never be stored in this envelope.
 */
export interface SecretCiphertextEnvelope extends SecretCiphertextMetadata {
  readonly nonce: string;
  readonly authenticationTag: string;
  readonly ciphertext: string;
}

export interface SecretEncryptionPort {
  /** Encrypts with the active key and authenticates the supplied context and metadata. */
  encrypt(input: {
    readonly plaintext: string;
    readonly context: SecretEncryptionContext;
  }): Promise<Result<SecretCiphertextEnvelope>>;

  /**
   * Decrypts only when the envelope is supported and the supplied context
   * exactly matches the context used during encryption and has not expired.
   */
  decrypt(input: {
    readonly envelope: SecretCiphertextEnvelope;
    readonly context: SecretEncryptionContext;
  }): Promise<Result<string>>;

  /**
   * Re-encrypts under the active key without changing the authenticated
   * context. Implementations retain old key versions until their ciphertexts
   * have been rewrapped or expired/deleted.
   */
  rewrap(input: {
    readonly envelope: SecretCiphertextEnvelope;
    readonly context: SecretEncryptionContext;
  }): Promise<Result<SecretCiphertextEnvelope>>;
}

export const secretEncryptionPort =
  createPortToken<SecretEncryptionPort>("core.secret-encryption");

/**
 * Deterministic associated-data encoding shared by encryption providers.
 * Context and key-selection metadata are both authenticated. The tuple format
 * and field order are versioned; do not replace with arbitrary object serialization.
 */
export function createSecretEncryptionAad(
  context: SecretEncryptionContext,
  metadata: SecretCiphertextMetadata
): string {
  const contextValues = [
    context.purpose,
    context.tenantId,
    context.resourceType,
    context.resourceId
  ];
  if (contextValues.some(value =>
    typeof value !== "string" || value.length === 0 || value.trim() !== value
  )) {
    throw new TypeError("Secret encryption context identifiers must be non-empty and unpadded.");
  }

  if (
    context.expiresAt !== null && (
      typeof context.expiresAt !== "string" ||
      !Number.isFinite(Date.parse(context.expiresAt)) ||
      new Date(context.expiresAt).toISOString() !== context.expiresAt
    )
  ) {
    throw new TypeError("Secret encryption context expiry must be a canonical ISO-8601 UTC timestamp.");
  }

  if (
    metadata.formatVersion !== 1 ||
    typeof metadata.algorithm !== "string" ||
    metadata.algorithm.length === 0 ||
    metadata.algorithm.trim() !== metadata.algorithm ||
    typeof metadata.keyId !== "string" ||
    metadata.keyId.length === 0 ||
    metadata.keyId.trim() !== metadata.keyId
  ) {
    throw new TypeError("Secret ciphertext metadata is invalid or unsupported.");
  }

  return JSON.stringify([
    "clarity.secret-encryption-aad.v1",
    metadata.formatVersion,
    metadata.algorithm,
    metadata.keyId,
    context.purpose,
    context.tenantId,
    context.resourceType,
    context.resourceId,
    context.expiresAt
  ]);
}
