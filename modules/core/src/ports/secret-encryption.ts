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
  /** Canonical ISO-8601 UTC timestamp; callers must enforce expiry before decrypting. */
  readonly expiresAt: string;
}

/**
 * Versioned, serializable ciphertext metadata. keyId is an opaque, non-secret
 * key identifier; key material must never be stored in this envelope.
 */
export interface SecretCiphertextEnvelope {
  readonly formatVersion: 1;
  readonly algorithm: string;
  readonly keyId: string;
  readonly nonce: string;
  readonly authenticationTag: string;
  readonly ciphertext: string;
}

export interface SecretEncryptionPort {
  /** Encrypts with the active key and authenticates the supplied context. */
  encrypt(input: {
    readonly plaintext: string;
    readonly context: SecretEncryptionContext;
  }): Promise<Result<SecretCiphertextEnvelope>>;

  /**
   * Decrypts only when the envelope is supported and the supplied context
   * exactly matches the context used during encryption.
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
 * The tuple format and field order are versioned; do not replace with
 * arbitrary object serialization.
 */
export function createSecretEncryptionContextAad(context: SecretEncryptionContext): string {
  const values = [
    context.purpose,
    context.tenantId,
    context.resourceType,
    context.resourceId
  ];
  if (values.some(value =>
    typeof value !== "string" || value.length === 0 || value.trim() !== value
  )) {
    throw new TypeError("Secret encryption context identifiers must be non-empty and unpadded.");
  }

  if (
    typeof context.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(context.expiresAt)) ||
    new Date(context.expiresAt).toISOString() !== context.expiresAt
  ) {
    throw new TypeError("Secret encryption context expiry must be a canonical ISO-8601 UTC timestamp.");
  }

  return JSON.stringify([
    "clarity.secret-encryption-context.v1",
    context.purpose,
    context.tenantId,
    context.resourceType,
    context.resourceId,
    context.expiresAt
  ]);
}
