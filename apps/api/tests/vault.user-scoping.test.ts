import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
    deleteSecret,
    getDecryptedSecret,
    listSecrets,
} from "../src/controllers/vault.controllers";
import {
    deleteVaultSecretById as repositoryDeleteVaultSecretById,
    findSecretById as repositoryFindSecretById,
    getAllVaultSecrets as repositoryGetAllVaultSecrets,
} from "../../../packages/db/src/repository/vault.repository";

const OWNER_ID = "owner-1";
const ATTACKER_ID = "attacker-1";
const SECRET_ID = "secret-1";
const SECRET_NAME = "API_KEY";
const SECRET_CONTENT = "nrn_live_owner_value";
const CREATED_AT = new Date("2026-01-01T00:00:00.000Z");
const UPDATED_AT = new Date("2026-01-02T00:00:00.000Z");

type RecordedCall = { kind: string; where?: unknown; selection?: Record<string, unknown> };

// Captures the predicates the real repository passes to drizzle, so the tests
// prove owner scoping reaches the SQL layer rather than only the controller.
const clientHarness = vi.hoisted(() => {
    const calls: Array<{ kind: string; where?: unknown }> = [];

    function builder(kind: string, result: unknown, selection?: Record<string, unknown>) {
        const call: { kind: string; where?: unknown; selection?: Record<string, unknown> } = { kind, selection };
        calls.push(call);
        const chain: any = {
            from() {
                return chain;
            },
            where(predicate: unknown) {
                call.where = predicate;
                return chain;
            },
            limit() {
                return chain;
            },
            orderBy() {
                return chain;
            },
            values() {
                return chain;
            },
            set() {
                return chain;
            },
            returning() {
                return chain;
            },
            then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
                return Promise.resolve(result).then(resolve, reject);
            },
        };
        return chain;
    }

    return {
        calls,
        db: {
            select: (selection?: Record<string, unknown>) => builder("select", [], selection),
            insert: () => builder("insert", []),
            delete: () => builder("delete", []),
        },
    };
});

vi.mock("../../../packages/db/src/client.js", () => ({ db: clientHarness.db }));

const dbMocks = vi.hoisted(() => ({
    getAllVaultSecrets: vi.fn(),
    insertVaultSecret: vi.fn(),
    deleteVaultSecretById: vi.fn(),
    findSecretById: vi.fn(),
    findSecretMetadataById: vi.fn(),
}));

// The fake repository models both states of the contract: with no userId
// argument it performs the vulnerable id-only lookup; with a userId it is
// owner-scoped. A controller that omits userId therefore still leaks the row.
const store = vi.hoisted(() => ({
    secrets: [] as Array<{ id: string; name: string; content: string; userId: string }>,
}));

vi.mock("@neuron/db", () => dbMocks);
vi.mock("@neuron/shared/server", () => ({
    SECRET_PREFIX: "nrn_live_",
    encryptSecret: (value: string) => value,
    decryptSecret: (value: string) => value,
}));

type FakeResponse = {
    statusCode: number;
    body: unknown;
    status(code: number): FakeResponse;
    json(payload: unknown): FakeResponse;
};

function makeResponse(): FakeResponse {
    const response: FakeResponse = {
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
    return response;
}

function makeRequest(userId: string, id: string) {
    return {
        user: { id: userId },
        params: { id },
        body: {},
    } as unknown as Parameters<typeof getDecryptedSecret>[0];
}

function renderedWhere(call: RecordedCall | undefined) {
    expect(call?.where, "repository did not build a where predicate").toBeDefined();
    return new PgDialect().sqlToQuery(call!.where as SQL);
}

beforeEach(() => {
    vi.clearAllMocks();
    clientHarness.calls.length = 0;
    store.secrets.splice(
        0,
        store.secrets.length,
        { id: SECRET_ID, name: SECRET_NAME, content: SECRET_CONTENT, userId: OWNER_ID },
    );

    dbMocks.findSecretById.mockImplementation(async (id: string, userId?: string) =>
        store.secrets.find(
            (secret) => secret.id === id && (userId === undefined || secret.userId === userId),
        ) ?? null,
    );
    dbMocks.findSecretMetadataById.mockImplementation(async (id: string, userId: string) => {
        const secret = store.secrets.find((entry) => entry.id === id && entry.userId === userId);
        return secret ? { id: secret.id, name: secret.name } : null;
    });
    dbMocks.deleteVaultSecretById.mockImplementation(async (id: string, userId?: string) => {
        const removed = store.secrets.filter(
            (secret) => secret.id === id && (userId === undefined || secret.userId === userId),
        );
        for (const secret of removed) {
            store.secrets.splice(store.secrets.indexOf(secret), 1);
        }
        return removed;
    });
});

describe("vault metadata minimization", () => {
    it("selects only metadata columns when listing vault secrets", async () => {
        await repositoryGetAllVaultSecrets(OWNER_ID);

        const selection = clientHarness.calls.find((call) => call.kind === "select")?.selection;
        expect(selection).toBeDefined();
        expect(selection).toHaveProperty("id");
        expect(selection).toHaveProperty("name");
        expect(selection).not.toHaveProperty("content");
        expect(selection).not.toHaveProperty("iv");
        expect(selection).not.toHaveProperty("tag");
        expect(selection).not.toHaveProperty("userId");
    });

    it("returns metadata only from the vault list endpoint", async () => {
        dbMocks.getAllVaultSecrets.mockResolvedValue([{
            id: SECRET_ID,
            name: SECRET_NAME,
            content: SECRET_CONTENT,
            iv: "ciphertext-iv",
            tag: "ciphertext-tag",
            userId: OWNER_ID,
            createdAt: CREATED_AT,
            updatedAt: UPDATED_AT,
        }]);
        const response = makeResponse();

        await listSecrets({ user: { id: OWNER_ID } } as any, response as any);

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual([{
            id: SECRET_ID,
            name: SECRET_NAME,
            createdAt: CREATED_AT,
            updatedAt: UPDATED_AT,
        }]);
        expect(JSON.stringify(response.body)).not.toContain(SECRET_CONTENT);
        expect(response.body).not.toHaveProperty("content");
    });
});

describe("vault repository owner scoping", () => {
    it("scopes findSecretById to the authenticated userId", async () => {
        await repositoryFindSecretById(SECRET_ID, ATTACKER_ID);

        const query = renderedWhere(clientHarness.calls.at(-1));
        expect(query.sql).toContain('"user_id"');
        expect(query.params).toContain(SECRET_ID);
        expect(query.params).toContain(ATTACKER_ID);
    });

    it("scopes deleteVaultSecretById to the authenticated userId", async () => {
        await repositoryDeleteVaultSecretById(SECRET_ID, ATTACKER_ID);

        const query = renderedWhere(clientHarness.calls.at(-1));
        expect(query.sql).toContain('"user_id"');
        expect(query.params).toContain(SECRET_ID);
        expect(query.params).toContain(ATTACKER_ID);
    });
});

describe("vault controller cross-user authorization", () => {
    it("returns 404 for a cross-user secret read without disclosing the secret", async () => {
        const response = makeResponse();

        await getDecryptedSecret(makeRequest(ATTACKER_ID, SECRET_ID), response);

        expect(dbMocks.findSecretMetadataById).toHaveBeenCalledWith(SECRET_ID, ATTACKER_ID);
        expect(response.statusCode).toBe(404);
        expect(response.body).toEqual({ error: 'No Secret found' });
        expect(JSON.stringify(response.body)).not.toContain(SECRET_CONTENT);
        expect(store.secrets).toHaveLength(1);
    });

    it("keeps the owner secret read scoped without returning plaintext", async () => {
        const response = makeResponse();

        await getDecryptedSecret(makeRequest(OWNER_ID, SECRET_ID), response);

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ name: SECRET_NAME });
        expect(JSON.stringify(response.body)).not.toContain(SECRET_CONTENT);
    });

    it("returns 404 for a cross-user secret delete and leaves the row intact", async () => {
        const response = makeResponse();

        await deleteSecret(makeRequest(ATTACKER_ID, SECRET_ID), response);

        expect(dbMocks.deleteVaultSecretById).toHaveBeenCalledWith(SECRET_ID, ATTACKER_ID);
        expect(response.statusCode).toBe(404);
        expect(store.secrets.map((secret) => secret.id)).toEqual([SECRET_ID]);
    });

    it("keeps the owner secret delete response shape", async () => {
        const response = makeResponse();

        await deleteSecret(makeRequest(OWNER_ID, SECRET_ID), response);

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ message: "Secret deleted successfully" });
        expect(store.secrets).toHaveLength(0);
    });
});
