import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret, SECRET_PREFIX } from "@neuron/shared/server";

const repository = vi.hoisted(() => ({
    findSecretByName: vi.fn(),
}));

vi.mock("../repository", () => ({
    findSecretByName: repository.findSecretByName,
}));

import { VaultService } from "./VaultService";

const USER_ID = "user-1";

describe("VaultService.resolve contract", () => {
    const originalKey = process.env.ENCRYPTION_KEY;

    beforeEach(() => {
        process.env.ENCRYPTION_KEY = "11".repeat(32);
        repository.findSecretByName.mockReset();
    });

    afterEach(() => {
        if (originalKey === undefined) {
            delete process.env.ENCRYPTION_KEY;
        } else {
            process.env.ENCRYPTION_KEY = originalKey;
        }
    });

    it("returns decrypted plaintext (never stored ciphertext) on first and cached calls", async () => {
        const plaintext = "live-plaintext-value";
        const ciphertext = encryptSecret(plaintext);
        expect(ciphertext).not.toContain(plaintext);

        repository.findSecretByName.mockResolvedValue({
            id: "legacy-secret-row",
            name: "API_KEY",
            content: ciphertext,
            userId: USER_ID,
        });

        const service = new VaultService(USER_ID, async (value) => decryptSecret(value));

        await expect(service.resolve("API_KEY")).resolves.toBe(plaintext);
        await expect(service.resolve("API_KEY")).resolves.toBe(plaintext);
        expect(repository.findSecretByName).toHaveBeenCalledTimes(1);
        expect(repository.findSecretByName).toHaveBeenCalledWith("API_KEY", USER_ID);
    });

    it("delegates encrypted row decoding with the persisted row identity", async () => {
        const decoder = vi.fn(async (_content: string, _secretId: string) => "versioned-value");
        repository.findSecretByName.mockResolvedValue({
            id: "secret-row-1",
            name: "VERSIONED_KEY",
            content: '{"formatVersion":1}',
            userId: USER_ID,
        });

        const service = new VaultService(USER_ID, decoder);

        await expect(service.resolve("VERSIONED_KEY")).resolves.toBe("versioned-value");
        expect(decoder).toHaveBeenCalledWith('{"formatVersion":1}', "secret-row-1");
    });

    it("returns an already-plaintext prefixed secret unchanged", async () => {
        const plaintext = `${SECRET_PREFIX}already-plain`;
        repository.findSecretByName.mockResolvedValue({
            name: "PREFIXED_KEY",
            content: plaintext,
            userId: USER_ID,
        });

        const service = new VaultService(USER_ID, async (value) => value);

        await expect(service.resolve("PREFIXED_KEY")).resolves.toBe(plaintext);
    });

    it("keeps the missing-secret error and userId-scoped lookup unchanged", async () => {
        repository.findSecretByName.mockResolvedValue(null);

        const service = new VaultService(USER_ID, async (value) => value);

        await expect(service.resolve("MISSING")).rejects.toThrow(
            "Vault secret not found: MISSING",
        );
        expect(repository.findSecretByName).toHaveBeenCalledWith("MISSING", USER_ID);
    });
});
