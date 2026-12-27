import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    createSecret,
    deleteSecret,
    getDecryptedSecret,
} from "../src/controllers/vault.controllers";

const OWNER_ID = "owner-1";
const ATTACKER_ID = "attacker-1";
const SECRET_ID = "secret-1";
const SECRET_NAME = "API_KEY";
const SECRET_VALUE = "nrn_live_abcdef123456";
const SECRET_LIKE_ID = "nrn_live_identifier123456";

const mocks = vi.hoisted(() => ({
    getAllVaultSecrets: vi.fn(),
    insertVaultSecret: vi.fn(),
    deleteVaultSecretById: vi.fn(),
    findSecretMetadataById: vi.fn(),
    encryptVaultSecret: vi.fn(async (value: string) => `v1:${value}`),
    encryptSecret: vi.fn((value: string) => `legacy:${value}`),
    SECRET_PREFIX: "nrn_live_",
}));

vi.mock("@neuron/db", () => mocks);
vi.mock("@neuron/shared/server", () => ({ SECRET_PREFIX: mocks.SECRET_PREFIX, encryptSecret: mocks.encryptSecret }));
vi.mock("../src/adapters/credentialSecretReader.js", () => ({
    credentialSecretReader: { encryptVaultSecret: mocks.encryptVaultSecret }
}));

type FakeResponse = {
    statusCode: number;
    body: unknown;
    status(code: number): FakeResponse;
    json(payload: unknown): FakeResponse;
};

function makeResponse(): FakeResponse {
    return {
        statusCode: 200,
        body: undefined,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: unknown) {
            this.body = payload;
            return this;
        },
    };
}

function makeRequest(userId: string, id: string, body: unknown = {}) {
    return {
        user: { id: userId },
        params: { id },
        body,
    } as unknown as Parameters<typeof getDecryptedSecret>[0];
}

function captureConsole() {
    const output: string[] = [];
    const render = (value: unknown) => {
        if (value instanceof Error) {
            return `${value.name}: ${value.message}\n${value.stack ?? ""}`;
        }
        if (typeof value === "string") return value;
        try {
            return JSON.stringify(value) ?? String(value);
        } catch {
            return String(value);
        }
    };
    const spies = [
        vi.spyOn(console, "log"),
        vi.spyOn(console, "dir"),
        vi.spyOn(console, "error"),
        vi.spyOn(console, "info"),
        vi.spyOn(console, "warn"),
        vi.spyOn(console, "debug"),
    ].map((spy) =>
        spy.mockImplementation((...args: unknown[]) => {
            output.push(args.map(render).join(" "));
        }),
    );
    return {
        output,
        restore: () => spies.forEach((spy) => spy.mockRestore()),
    };
}

describe("HTTP vault reveal minimization", () => {
    beforeEach(() => {
        vi.stubEnv("NODE_ENV", "test");
        vi.stubEnv("SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS", "true");
        vi.clearAllMocks();
        mocks.encryptVaultSecret.mockImplementation(async (value: string) => `v1:${value}`);
        mocks.findSecretMetadataById.mockResolvedValue({
            id: SECRET_ID,
            name: SECRET_NAME,
            content: SECRET_VALUE,
            userId: OWNER_ID,
        });
        mocks.insertVaultSecret.mockResolvedValue({ id: SECRET_ID });
        mocks.deleteVaultSecretById.mockResolvedValue([]);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    it("returns metadata only for the owner and never decrypts a secret", async () => {
        const response = makeResponse();

        await getDecryptedSecret(makeRequest(OWNER_ID, SECRET_ID), response);

        expect(mocks.findSecretMetadataById).toHaveBeenCalledWith(SECRET_ID, OWNER_ID);
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ name: SECRET_NAME });
        expect(JSON.stringify(response.body)).not.toContain(SECRET_VALUE);

    });

    it("keeps 404 owner scoping and does not decrypt a cross-user secret", async () => {
        mocks.findSecretMetadataById.mockResolvedValue(null);
        const response = makeResponse();

        await getDecryptedSecret(makeRequest(ATTACKER_ID, SECRET_ID), response);

        expect(mocks.findSecretMetadataById).toHaveBeenCalledWith(SECRET_ID, ATTACKER_ID);
        expect(response.statusCode).toBe(404);
        expect(response.body).toEqual({ error: "No Secret found" });

    });

    it("logs a redacted reveal failure and returns a generic error", async () => {
        mocks.findSecretMetadataById.mockRejectedValue(
            new Error(`vault lookup failed for ${SECRET_VALUE}`),
        );
        const capture = captureConsole();
        const response = makeResponse();

        await getDecryptedSecret(makeRequest(OWNER_ID, SECRET_ID), response);

        const text = capture.output.join("\n");
        capture.restore();

        expect(response.statusCode).toBe(500);
        expect(response.body).toEqual({ error: "Decryption failed" });
        expect(JSON.stringify(response.body)).not.toContain(SECRET_VALUE);
        expect(text).not.toContain(SECRET_VALUE);
        expect(text).toContain("[REDACTED]");
    });

    it("stores new non-prefixed vault values as v1 envelopes bound to the generated row ID", async () => {
        const response = makeResponse();

        await createSecret(
            makeRequest(OWNER_ID, SECRET_ID, { name: SECRET_NAME, value: "ordinary-secret-value" }),
            response,
        );

        expect(response.statusCode).toBe(201);
        expect(mocks.encryptVaultSecret).toHaveBeenCalledWith(
            "ordinary-secret-value",
            OWNER_ID,
            expect.any(String),
        );
        const inserted = mocks.insertVaultSecret.mock.calls[0]![0];
        expect(inserted.id).toEqual(expect.any(String));
        expect(inserted.content).toBe("v1:ordinary-secret-value");
        expect(inserted.iv).toBe(inserted.content);
        expect(inserted.tag).toBe(inserted.content);
    });

    it("retains legacy writes until every API replica has dual-format readers", async () => {
        vi.stubEnv("SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS", "false");
        const response = makeResponse();

        await createSecret(
            makeRequest(OWNER_ID, SECRET_ID, { name: SECRET_NAME, value: "rolling-upgrade-secret" }),
            response,
        );

        expect(response.statusCode).toBe(201);
        expect(mocks.encryptSecret).toHaveBeenCalledWith("rolling-upgrade-secret");
        expect(mocks.encryptVaultSecret).not.toHaveBeenCalled();
        const inserted = mocks.insertVaultSecret.mock.calls[0]![0];
        expect(inserted.content).toBe("legacy:rolling-upgrade-secret");
        expect(inserted.id).toEqual(expect.any(String));
    });

    it("logs a redacted create failure and returns a generic error", async () => {
        mocks.insertVaultSecret.mockRejectedValue(
            new Error(`encrypt failed for ${SECRET_VALUE}`),
        );
        const capture = captureConsole();
        const response = makeResponse();

        await createSecret(
            makeRequest(OWNER_ID, SECRET_ID, { name: SECRET_NAME, value: SECRET_VALUE }),
            response,
        );

        const text = capture.output.join("\n");
        capture.restore();

        expect(response.statusCode).toBe(500);
        expect(response.body).toEqual({ error: "Failed to create secret" });
        expect(JSON.stringify(response.body)).not.toContain(SECRET_VALUE);
        expect(text).not.toContain(SECRET_VALUE);
        expect(text).toContain("[REDACTED]");
    });

    it("redacts secret-like identifiers in delete diagnostics", async () => {
        const capture = captureConsole();
        const response = makeResponse();

        await deleteSecret(makeRequest(OWNER_ID, SECRET_LIKE_ID), response);

        const text = capture.output.join("\n");
        capture.restore();

        expect(mocks.deleteVaultSecretById).toHaveBeenCalledWith(SECRET_LIKE_ID, OWNER_ID);
        expect(response.statusCode).toBe(404);
        expect(text).not.toContain(SECRET_LIKE_ID);
        expect(text).toContain("[REDACTED]");
    });
});
