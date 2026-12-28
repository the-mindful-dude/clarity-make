import { createDecipheriv } from "node:crypto";
import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";

const ALGORITHM: "aes-256-gcm" = "aes-256-gcm";
const LEGACY_CIPHERTEXT = /^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$/;

export interface LegacySecretDecryptionKeyProvider {
  /** Returns a caller-owned copy of the historical 256-bit ENCRYPTION_KEY. */
  getLegacyKey(): Promise<Uint8Array>;
}

export interface LegacySecretDecryptor {
  /** Decrypts only the historical iv:tag:hex-ciphertext format. */
  decrypt(ciphertext: string): Promise<Result<string>>;
}

const KEY_UNAVAILABLE: ApplicationError = {
  code: "LEGACY_SECRET_KEY_UNAVAILABLE",
  message: "The legacy secret decryption key is unavailable.",
  retryable: true
};
const DECRYPTION_FAILED: ApplicationError = {
  code: "LEGACY_SECRET_DECRYPTION_FAILED",
  message: "The legacy secret value is malformed or cannot be authenticated.",
  retryable: false
};

/**
 * Read-only compatibility adapter for the retired ENCRYPTION_KEY storage
 * format. It never encrypts, reads process.env, logs secret data, or returns
 * cryptographic failure details. The supplied key provider owns key custody.
 */
export function createNodeLegacySecretDecryptor(
  keyProvider: LegacySecretDecryptionKeyProvider
): LegacySecretDecryptor {
  return {
    async decrypt(value): Promise<Result<string>> {
      if (typeof value !== "string" || !LEGACY_CIPHERTEXT.test(value)) {
        return failure(DECRYPTION_FAILED);
      }
      let key: Buffer | null = null;
      let material: Uint8Array | null = null;
      try {
        material = await keyProvider.getLegacyKey();
      } catch {
        return failure(KEY_UNAVAILABLE);
      }
      if (!(material instanceof Uint8Array) || material.byteLength !== 32) {
        if (material instanceof Uint8Array) material.fill(0);
        return failure(KEY_UNAVAILABLE);
      }
      try {
        key = Buffer.from(material);
        const [ivHex, tagHex, ciphertextHex] = value.split(":");
        const decipher = createDecipheriv(
          ALGORITHM,
          key,
          Buffer.from(ivHex!, "hex"),
          { authTagLength: 16 }
        );
        decipher.setAuthTag(Buffer.from(tagHex!, "hex"));
        const plaintext = Buffer.concat([
          decipher.update(Buffer.from(ciphertextHex!, "hex")),
          decipher.final()
        ]);
        return success(plaintext.toString("utf8"));
      } catch {
        return failure(DECRYPTION_FAILED);
      } finally {
        key?.fill(0);
        // The provider contract returns a caller-owned copy specifically so
        // this adapter can erase it after copying into its working buffer.
        material.fill(0);
      }
    }
  };
}
