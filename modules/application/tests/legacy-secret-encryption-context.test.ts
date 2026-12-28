import { describe, expect, it } from "vitest";
import {
  createLegacyVaultSecretEncryptionContext,
  createLegacyWorkflowDeploymentSecretEncryptionContext
} from "../src/maintenance/legacy-secret-encryption-context.js";
import { createSecretEncryptionAad } from "@repo/core/client";

describe("legacy credential encryption contexts", () => {
  it("binds vault credentials to the owning user and stable secret row ID with no expiry", () => {
    const context = createLegacyVaultSecretEncryptionContext("user-1", "secret-1");
    expect(context).toEqual({
      purpose: "vault-secret",
      tenantId: "user-1",
      resourceType: "vault-secret",
      resourceId: "secret-1",
      expiresAt: null
    });
    const aad = createSecretEncryptionAad(context, {
      formatVersion: 1, algorithm: "AES-256-GCM", keyId: "key-v1"
    });
    expect(aad).toContain('"vault-secret"');
    expect(aad).toContain("null");
  });

  it("uses a distinct purpose and resource type for deployed workflow credentials", () => {
    const context = createLegacyWorkflowDeploymentSecretEncryptionContext("user-1", "deployment-1");
    expect(context).toEqual({
      purpose: "workflow-deployment-secret",
      tenantId: "user-1",
      resourceType: "workflow-deployment",
      resourceId: "deployment-1",
      expiresAt: null
    });
    expect(context).not.toEqual(createLegacyVaultSecretEncryptionContext("user-1", "deployment-1"));
  });

  it.each([
    ["", "secret-1"],
    ["user-1", ""],
    [" user-1", "secret-1"],
    ["user-1", "secret-1 "]
  ])("rejects malformed tenant or row identity", (userId, resourceId) => {
    expect(() => createLegacyVaultSecretEncryptionContext(userId, resourceId)).toThrow(TypeError);
  });
});
