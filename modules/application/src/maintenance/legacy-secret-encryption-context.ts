import type { SecretEncryptionContext } from "@repo/core/client";

function createPermanentCredentialContext(
  purpose: string,
  resourceType: string,
  userId: string,
  resourceId: string
): SecretEncryptionContext {
  for (const identifier of [userId, resourceId]) {
    if (typeof identifier !== "string" || identifier.length === 0 || identifier.trim() !== identifier) {
      throw new TypeError("Legacy credential identity must be non-empty and unpadded.");
    }
  }
  return {
    purpose,
    tenantId: userId,
    resourceType,
    resourceId,
    // These records have no established expiry. Null is authenticated as a
    // deliberate permanent lifetime; no synthetic/far-future date is used.
    expiresAt: null
  };
}

/** Authenticated identity for a user-owned row in the legacy secrets table. */
export function createLegacyVaultSecretEncryptionContext(
  userId: string,
  secretId: string
): SecretEncryptionContext {
  return createPermanentCredentialContext("vault-secret", "vault-secret", userId, secretId);
}

/** Authenticated identity for a user-owned deployed workflow credential. */
export function createLegacyWorkflowDeploymentSecretEncryptionContext(
  userId: string,
  deploymentId: string
): SecretEncryptionContext {
  return createPermanentCredentialContext(
    "workflow-deployment-secret",
    "workflow-deployment",
    userId,
    deploymentId
  );
}
