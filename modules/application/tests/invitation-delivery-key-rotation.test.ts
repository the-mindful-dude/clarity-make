import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type {
  PersistencePort,
  PersistenceSession,
  SecretCiphertextEnvelope,
  SecretEncryptionPort
} from "@repo/core/client";
import { rotatePostgresInvitationDeliveryKeys } from "../src/maintenance/invitation-delivery.js";

const envelope: SecretCiphertextEnvelope = {
  formatVersion: 1,
  algorithm: "AES-256-GCM",
  keyId: "key-v1",
  nonce: "AAAAAAAAAAAAAAAA",
  authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA",
  ciphertext: "opaque-ciphertext"
};

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    id: "intent-1",
    tenant_id: "tenant-1",
    resource_type: "organization" as const,
    resource_id: "invitation-1",
    expires_at: "2027-01-03T00:00:00.000Z",
    encrypted_payload: envelope,
    ...overrides
  };
}

function harness(rows: readonly Record<string, unknown>[], rewrap: SecretEncryptionPort["rewrap"]) {
  const updates: Array<{ text: string; values: readonly unknown[] }> = [];
  const statements: Array<{ text: string; values: readonly unknown[] }> = [];
  const session: PersistenceSession = {
    async query<T extends Record<string, unknown>>(statement: { text: string; values: readonly unknown[] }) {
      statements.push(statement);
      if (statement.text.startsWith("SELECT")) return rows as readonly T[];
      updates.push(statement);
      return [] as unknown as readonly T[];
    }
  };
  const persistence = {
    async query() { return success([]); },
    async transaction<T>(work: (session: PersistenceSession) => Promise<T>) {
      try { return success(await work(session)); }
      catch { return failure({ code: "TRANSACTION_FAILED", message: "transaction failed", retryable: true }); }
    }
  } as PersistencePort;
  const encryption = { rewrap } as SecretEncryptionPort;
  return { persistence, encryption, updates, statements };
}

describe("invitation delivery key rotation", () => {
  it("rewraps a bounded pending batch with the exact authenticated invitation context", async () => {
    const rewrapped = { ...envelope, keyId: "key-v2", nonce: "BBBBBBBBBBBBBBBB" };
    const rewrap = vi.fn(async () => success(rewrapped));
    const h = harness([candidate()], rewrap);
    const result = await rotatePostgresInvitationDeliveryKeys({
      persistence: h.persistence,
      encryption: h.encryption,
      limit: 25
    });

    expect(result).toEqual({
      ok: true,
      value: { scanned: 1, rewrapped: 1, unchanged: 0 }
    });
    expect(h.statements[0]?.text).toContain('"status" = \'pending\'');
    expect(h.statements[0]?.text).toContain("FOR UPDATE SKIP LOCKED");
    expect(h.statements[0]?.values).toEqual([25]);
    expect(rewrap).toHaveBeenCalledWith({
      envelope,
      context: {
        purpose: "invitation-delivery",
        tenantId: "tenant-1",
        resourceType: "organization-invitation",
        resourceId: "invitation-1",
        expiresAt: "2027-01-03T00:00:00.000Z"
      }
    });
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0]?.values).toEqual(["intent-1", JSON.stringify(rewrapped)]);
  });

  it("does not rewrite ciphertext already using the active key", async () => {
    const h = harness([candidate()], async () => success(envelope));
    await expect(rotatePostgresInvitationDeliveryKeys({
      persistence: h.persistence,
      encryption: h.encryption
    })).resolves.toEqual({
      ok: true,
      value: { scanned: 1, rewrapped: 0, unchanged: 1 }
    });
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0]?.text).toContain('SET "updated_at" = clock_timestamp()');
    expect(h.updates[0]?.values).toEqual(["intent-1"]);
  });

  it("fails closed before any writes when a persisted envelope is malformed", async () => {
    const h = harness([candidate({ encrypted_payload: { formatVersion: 2 } })], vi.fn());
    await expect(rotatePostgresInvitationDeliveryKeys({
      persistence: h.persistence,
      encryption: h.encryption
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVITATION_DELIVERY_ROTATION_ROW_INVALID" }
    });
    expect(h.updates).toHaveLength(0);
  });

  it("does not partially update a batch when historical-key decryption fails", async () => {
    const rewrap = vi.fn()
      .mockResolvedValueOnce(success({ ...envelope, keyId: "key-v2" }))
      .mockResolvedValueOnce(failure({
        code: "SECRET_DECRYPTION_FAILED",
        message: "ciphertext cannot be authenticated",
        retryable: false
      }));
    const h = harness([candidate({ id: "intent-1" }), candidate({ id: "intent-2", resource_type: "workspace", resource_id: "invitation-2" })], rewrap);
    await expect(rotatePostgresInvitationDeliveryKeys({
      persistence: h.persistence,
      encryption: h.encryption
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "SECRET_DECRYPTION_FAILED" }
    });
    expect(h.updates).toHaveLength(0);
  });

  it("rejects unbounded batch sizes before opening a transaction", async () => {
    const h = harness([], vi.fn());
    await expect(rotatePostgresInvitationDeliveryKeys({
      persistence: h.persistence,
      encryption: h.encryption,
      limit: 101
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_INVITATION_DELIVERY_KEY_ROTATION" }
    });
    expect(h.statements).toHaveLength(0);
  });

  it("uses the Workspace invitation resource type for authenticated context", async () => {
    const rewrap = vi.fn(async () => success({ ...envelope, keyId: "key-v2" }));
    const h = harness([candidate({
      resource_type: "workspace",
      resource_id: "workspace-invitation-1"
    })], rewrap);
    const result = await rotatePostgresInvitationDeliveryKeys({
      persistence: h.persistence,
      encryption: h.encryption
    });
    expect(result.ok).toBe(true);
    expect(h.updates).toHaveLength(1);
    expect(rewrap).toHaveBeenCalledWith({
      envelope,
      context: {
        purpose: "invitation-delivery",
        tenantId: "tenant-1",
        resourceType: "workspace-invitation",
        resourceId: "workspace-invitation-1",
        expiresAt: "2027-01-03T00:00:00.000Z"
      }
    });
  });
});
