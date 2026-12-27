import { createCipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createNodeLegacySecretDecryptor } from "../src/server.js";

function legacyEncrypt(plaintext: string, key: Uint8Array): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [iv.toString("hex"), cipher.getAuthTag().toString("hex"), encrypted.toString("hex")].join(":");
}

describe("read-only legacy secret decryptor", () => {
  it("decrypts the historical iv:tag:hex format, including empty plaintext", async () => {
    const key = new Uint8Array(32).fill(0x31);
    const decryptor = createNodeLegacySecretDecryptor({ getLegacyKey: async () => new Uint8Array(key) });
    const ciphertext = legacyEncrypt("legacy deployment credential", key);
    await expect(decryptor.decrypt(ciphertext)).resolves.toEqual({
      ok: true, value: "legacy deployment credential"
    });
    await expect(decryptor.decrypt(legacyEncrypt("", key))).resolves.toEqual({ ok: true, value: "" });
  });

  it("rejects malformed, truncated and tampered legacy ciphertext without leaking details", async () => {
    const key = new Uint8Array(32).fill(0x42);
    const decryptor = createNodeLegacySecretDecryptor({ getLegacyKey: async () => new Uint8Array(key) });
    const ciphertext = legacyEncrypt("secret", key);
    const [iv, tag, body] = ciphertext.split(":");
    const variants = [
      "not-ciphertext",
      "a".repeat(24) + ":" + "b".repeat(32) + ":g0",
      iv + ":" + tag + ":" + (body!.slice(0, -2) + "00"),
      iv + ":" + tag!.slice(2) + ":" + body
    ];
    for (const value of variants) {
      await expect(decryptor.decrypt(value)).resolves.toMatchObject({
        ok: false, error: { code: "LEGACY_SECRET_DECRYPTION_FAILED" }
      });
    }
  });

  it("zeroizes provider-owned key copies after decryption", async () => {
    const key = new Uint8Array(32).fill(0x53);
    const supplied = new Uint8Array(key);
    const decryptor = createNodeLegacySecretDecryptor({getLegacyKey: async () => supplied});
    await expect(decryptor.decrypt(legacyEncrypt("secret", key))).resolves.toEqual({
      ok: true, value: "secret"
    });
    expect(supplied.every(byte => byte === 0)).toBe(true);
  });

  it("fails closed when the historical key is unavailable or not 256-bit", async () => {
    await expect(createNodeLegacySecretDecryptor({
      getLegacyKey: async () => { throw new Error("private provider failure"); }
    }).decrypt(legacyEncrypt("secret", new Uint8Array(32).fill(1))))
      .resolves.toMatchObject({ ok: false, error: { code: "LEGACY_SECRET_KEY_UNAVAILABLE" } });

    await expect(createNodeLegacySecretDecryptor({
      getLegacyKey: async () => new Uint8Array(16)
    }).decrypt("a".repeat(24) + ":" + "b".repeat(32) + ":"))
      .resolves.toMatchObject({ ok: false, error: { code: "LEGACY_SECRET_KEY_UNAVAILABLE" } });
  });
});
