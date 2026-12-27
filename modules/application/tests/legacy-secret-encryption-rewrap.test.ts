import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { PersistencePort, SecretEncryptionPort } from "@repo/core/client";
import type { LegacySecretDecryptor } from "@repo/core/server";
import { createPostgresLegacySecretEncryptionRewrapper } from "../src/maintenance/legacy-secret-encryption-rewrap.js";

const envelope = {
  formatVersion: 1 as const,
  algorithm: "AES-256-GCM",
  keyId: "active-v2",
  nonce: "AAAAAAAAAAAAAAAA",
  authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA",
  ciphertext: "AQ"
};

describe("PostgreSQL legacy credential rewrapper", () => {
  it("rewraps both stores atomically with tenant/row-bound contexts and bounded locks", async () => {
    const vault = [{id:"00000000-0000-4000-8000-000000000001",user_id:"00000000-0000-4000-8000-000000000011",content:"00112233445566778899aabb:00112233445566778899aabbccddeeff:aa"}];
    const deployments = [{id:"00000000-0000-4000-8000-000000000002",user_id:"00000000-0000-4000-8000-000000000022",secret_key:"00112233445566778899aabb:00112233445566778899aabbccddeeff:bb"}];
    const query = vi.fn(async (statement: {text:string;values:readonly unknown[]}) => {
      if (statement.text.includes('AS "remaining"')) return [{remaining:"0",unclassified:"0"}];
      if (statement.text.includes('FROM "secrets"')) return vault;
      if (statement.text.includes('FROM "deployed_workflows"')) return deployments;
      if (statement.text.includes('UPDATE "secrets"')) return [{id:vault[0]!.id}];
      if (statement.text.includes('UPDATE "deployed_workflows"')) return [{id:deployments[0]!.id}];
      throw new Error("Unexpected SQL");
    });
    const transaction = vi.fn(async (work: (session: {query: typeof query}) => Promise<unknown>) =>
      success(await work({query}))
    );
    const legacy = {decrypt: vi.fn(async (value:string) => success(value.endsWith(":aa") ? "vault-plaintext" : "deployment-plaintext"))} as unknown as LegacySecretDecryptor;
    const encrypt = vi.fn(async () => success(envelope));
    const persistence = {query:vi.fn(),transaction} as unknown as PersistencePort;
    const rewrapper = createPostgresLegacySecretEncryptionRewrapper({
      persistence,
      legacy,
      encryption:{encrypt} as unknown as SecretEncryptionPort,
      batchSize:7
    });

    const result = await rewrapper.runBatch();

    expect(result).toEqual(success({
      vaultScanned:1,vaultMigrated:1,vaultFailed:0,vaultOpaqueSkipped:0,
      deploymentScanned:1,deploymentMigrated:1,deploymentFailed:0,
      skippedConcurrentUpdates:0,remainingLegacyCiphertext:0,remainingUnclassifiedValues:0,complete:true
    }));
    expect(transaction).toHaveBeenCalledOnce();
    expect(query.mock.calls[0]![0].text).toContain("FOR UPDATE SKIP LOCKED");
    expect(query.mock.calls[0]![0].values).toEqual([7,false]);
    expect(encrypt).toHaveBeenNthCalledWith(1,{
      plaintext:"vault-plaintext",
      context:{purpose:"vault-secret",tenantId:vault[0]!.user_id,resourceType:"vault-secret",resourceId:vault[0]!.id,expiresAt:null}
    });
    expect(encrypt).toHaveBeenNthCalledWith(2,{
      plaintext:"deployment-plaintext",
      context:{purpose:"workflow-deployment-secret",tenantId:deployments[0]!.user_id,resourceType:"workflow-deployment",resourceId:deployments[0]!.id,expiresAt:null}
    });
  });

  it("opts into encrypting opaque vault credentials only when explicitly configured", async () => {
    const opaque = [{id:"00000000-0000-4000-8000-000000000001",user_id:"00000000-0000-4000-8000-000000000011",content:"nrn_live_opaque-value"}];
    const query = vi.fn(async (statement: {text:string;values:readonly unknown[]}) => {
      if (statement.text.includes('AS "remaining"')) return [{remaining:"0",unclassified:"0"}];
      if (statement.text.includes('FROM "secrets"')) {
        expect(statement.values).toEqual([5,true]);
        return opaque;
      }
      if (statement.text.includes('UPDATE "secrets"')) return [{id:opaque[0]!.id}];
      if (statement.text.includes('FROM "deployed_workflows"')) return [];
      throw new Error("Unexpected SQL");
    });
    const transaction = vi.fn(async (work: (session: {query: typeof query}) => Promise<unknown>) =>
      success(await work({query}))
    );
    const encrypt = vi.fn(async () => success(envelope));
    const result = await createPostgresLegacySecretEncryptionRewrapper({
      persistence:{transaction} as unknown as PersistencePort,
      legacy:{decrypt:vi.fn()} as unknown as LegacySecretDecryptor,
      encryption:{encrypt} as unknown as SecretEncryptionPort,
      batchSize:5,
      encryptPrefixedOpaqueVaultCredentials:true
    }).runBatch();
    expect(result).toMatchObject({ok:true,value:{vaultMigrated:1,complete:true}});
    expect(encrypt).toHaveBeenCalledWith({
      plaintext:"nrn_live_opaque-value",
      context:{purpose:"vault-secret",tenantId:opaque[0]!.user_id,resourceType:"vault-secret",resourceId:opaque[0]!.id,expiresAt:null}
    });
  });

  it("does not commit a partially migrated batch when legacy authentication fails", async () => {
    const query = vi.fn(async (statement: {text:string}) => {
      if (statement.text.includes('FROM "secrets"')) return [{id:"00000000-0000-4000-8000-000000000001",user_id:"00000000-0000-4000-8000-000000000011",content:"00112233445566778899aabb:00112233445566778899aabbccddeeff:aa"}];
      return [];
    });
    const transaction = vi.fn(async (work: (session: {query: typeof query}) => Promise<unknown>) => {
      try { return success(await work({query})); } catch { return failure({code:"ROLLBACK",message:"rolled back",retryable:false}); }
    });
    const result = await createPostgresLegacySecretEncryptionRewrapper({
      persistence:{transaction} as unknown as PersistencePort,
      legacy:{decrypt:vi.fn(async () => failure({code:"BAD_TAG",message:"bad",retryable:false}))} as unknown as LegacySecretDecryptor,
      encryption:{encrypt:vi.fn()} as unknown as SecretEncryptionPort
    }).runBatch();
    expect(result).toEqual(failure({
      code:"LEGACY_SECRET_ENCRYPTION_REWRAP_UNAVAILABLE",
      message:"Legacy secret encryption rewrap could not be completed.",
      retryable:true
    }));
    expect(transaction).toHaveBeenCalledOnce();
  });

  it("rejects unsafe batch sizes before opening a transaction", async () => {
    const transaction = vi.fn();
    const result = await createPostgresLegacySecretEncryptionRewrapper({
      persistence:{transaction} as unknown as PersistencePort,
      legacy:{decrypt:vi.fn()} as unknown as LegacySecretDecryptor,
      encryption:{encrypt:vi.fn()} as unknown as SecretEncryptionPort,
      batchSize:501
    }).runBatch();
    expect(result.ok).toBe(false);
    expect(transaction).not.toHaveBeenCalled();
  });
});
