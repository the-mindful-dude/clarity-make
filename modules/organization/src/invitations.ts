import { createHash, randomBytes, randomUUID } from "node:crypto";
import { failure, success } from "@repo/core/client";
import type { ApplicationError, Result, SecretEncryptionPort } from "@repo/core/client";
import type {
  OrganizationAuthorizationPort,
  OrganizationInvitationPort,
  OrganizationInvitationReceipt,
  OrganizationInvitationRepositoryPort
} from "./contracts.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

const CLOCK_UNAVAILABLE: ApplicationError = {
  code: "ORGANIZATION_INVITATION_CLOCK_UNAVAILABLE",
  message: "An invitation expiry could not be calculated safely.",
  retryable: true
};
const TOKEN_GENERATION_FAILED: ApplicationError = {
  code: "ORGANIZATION_INVITATION_TOKEN_GENERATION_FAILED",
  message: "A secure invitation token could not be generated.",
  retryable: true
};

function resolveInvitationTimes(now: () => Date): { readonly issuedAt: Date; readonly expiresAt: Date } | null {
  try {
    const issuedAtMs = now().getTime();
    const expiresAtMs = issuedAtMs + INVITATION_TTL_MS;
    if (!Number.isFinite(issuedAtMs) || !Number.isFinite(expiresAtMs)) return null;
    const issuedAt = new Date(issuedAtMs);
    const expiresAt = new Date(expiresAtMs);
    if (!Number.isFinite(issuedAt.getTime()) || !Number.isFinite(expiresAt.getTime())) return null;
    return { issuedAt, expiresAt };
  } catch {
    return null;
  }
}

export interface InvitationToken {
  readonly token: string;
  readonly tokenHash: string;
}

export function normalizeInvitationEmail(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  if (
    normalized.length === 0 ||
    normalized.length > 320 ||
    /\s/.test(normalized) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  ) return null;
  return normalized;
}

/** 256-bit URL-safe bearer token. Only its SHA-256 digest is persisted. */
export function createInvitationToken(): InvitationToken {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  return { token, tokenHash };
}

function digestInvitationToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

const INVALID_EMAIL: ApplicationError = {
  code: "INVALID_INVITATION_EMAIL",
  message: "A valid email address is required for an invitation.",
  retryable: false
};
const INVITATION_FORBIDDEN: ApplicationError = {
  code: "ORGANIZATION_INVITATION_FORBIDDEN",
  message: "The current Organization role cannot issue this invitation.",
  retryable: false
};
const INVITATION_INVALID: ApplicationError = {
  code: "ORGANIZATION_INVITATION_INVALID",
  message: "The invitation is invalid, expired, revoked, or does not match the verified account email.",
  retryable: false
};
const INVITATION_EXPIRED: ApplicationError = {
  code: "ORGANIZATION_INVITATION_EXPIRED",
  message: "The invitation has expired.",
  retryable: false
};
const MEMBER_EXISTS: ApplicationError = {
  code: "ORGANIZATION_MEMBERSHIP_ALREADY_EXISTS",
  message: "The verified account is already a member of this Organization.",
  retryable: false
};
const INVITATION_REVOKE_FORBIDDEN: ApplicationError = {
  code: "ORGANIZATION_INVITATION_REVOKE_FORBIDDEN",
  message: "The current Organization role cannot revoke invitations.",
  retryable: false
};
const INVITATION_NOT_PENDING: ApplicationError = {
  code: "ORGANIZATION_INVITATION_NOT_PENDING",
  message: "The invitation is no longer pending.",
  retryable: false
};

export interface OrganizationInvitationServiceDependencies {
  readonly authorization: OrganizationAuthorizationPort;
  readonly repository: OrganizationInvitationRepositoryPort;
  readonly now?: () => Date;
  readonly generateToken?: () => InvitationToken;
  readonly deliveryEncryption?: SecretEncryptionPort;
}

export function createOrganizationInvitationService(
  dependencies: OrganizationInvitationServiceDependencies
): OrganizationInvitationPort {
  const now = dependencies.now ?? (() => new Date());
  const generateToken = dependencies.generateToken ?? createInvitationToken;

  return {
    async create(input): Promise<Result<OrganizationInvitationReceipt>> {
      const normalizedEmail = normalizeInvitationEmail(input.email);
      if (!normalizedEmail) return failure(INVALID_EMAIL);
      if (
        !input.context.organizationId.trim() ||
        !input.context.actorId.trim() ||
        !dependencies.authorization.canInviteRole({
          context: input.context,
          role: input.role
        })
      ) return failure(INVITATION_FORBIDDEN);

      const times = resolveInvitationTimes(now);
      if (!times) return failure(CLOCK_UNAVAILABLE);

      let token: InvitationToken;
      try {
        const generated = generateToken();
        if (
          !generated ||
          typeof generated.token !== "string" ||
          !/^[A-Za-z0-9_-]{43}$/.test(generated.token) ||
          typeof generated.tokenHash !== "string" ||
          !/^[0-9a-f]{64}$/.test(generated.tokenHash) ||
          generated.tokenHash !== digestInvitationToken(generated.token)
        ) return failure(TOKEN_GENERATION_FAILED);
        token = generated;
      } catch {
        return failure(TOKEN_GENERATION_FAILED);
      }

      const invitationId = randomUUID();
      let deliveryEnvelope;
      if (dependencies.deliveryEncryption) {
        let encrypted;
        try {
          encrypted = await dependencies.deliveryEncryption.encrypt({
          plaintext: JSON.stringify({ recipientEmail: normalizedEmail, invitationToken: token.token }),
          context: { purpose: "invitation-delivery", tenantId: input.context.organizationId, resourceType: "organization-invitation", resourceId: invitationId, expiresAt: times.expiresAt.toISOString() }
          });
        } catch {
          return failure({ code: "ORGANIZATION_INVITATION_ENCRYPTION_FAILED", message: "The invitation delivery payload could not be encrypted.", retryable: true });
        }
        if (!encrypted.ok) return failure(encrypted.error);
        deliveryEnvelope = encrypted.value;
      }
      const persisted = await dependencies.repository.createOrReplacePending({
        id: invitationId,
        correlationId: input.correlationId,
        ...(deliveryEnvelope ? { deliveryEnvelope } : {}),
        organizationId: input.context.organizationId,
        normalizedEmail,
        role: input.role,
        tokenHash: token.tokenHash,
        invitedBy: input.context.actorId,
        createdAt: times.issuedAt,
        expiresAt: times.expiresAt
      });
      if (!persisted.ok) return failure(persisted.error);

      return success({
        invitationId: persisted.value.id,
        normalizedEmail,
        role: input.role,
        expiresAt: times.expiresAt.toISOString(),
        deliveryQueued: !!deliveryEnvelope,
        ...(!deliveryEnvelope ? { token: token.token } : {})
      });
    },

    async accept(input) {
      if (!input.emailVerified || !input.userId.trim()) return failure(INVITATION_INVALID);
      const normalizedEmail = normalizeInvitationEmail(input.verifiedEmail);
      if (!normalizedEmail) return failure(INVITATION_INVALID);
      if (
        typeof input.token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(input.token)
      ) return failure(INVITATION_INVALID);

      const accepted = await dependencies.repository.acceptPending({
        correlationId: input.correlationId,
        tokenHash: digestInvitationToken(input.token),
        normalizedEmail,
        userId: input.userId
      });
      if (!accepted.ok) return failure(accepted.error);
      switch (accepted.value.kind) {
        case "accepted":
          return success({
            organizationId: accepted.value.organizationId,
            role: accepted.value.role
          });
        case "expired":
          return failure(INVITATION_EXPIRED);
        case "already-member":
          return failure(MEMBER_EXISTS);
        case "invalid":
          return failure(INVITATION_INVALID);
      }
    },

    async revoke(input) {
      if (!dependencies.authorization.authorize({
        context: input.context,
        action: "manage-members"
      })) return failure(INVITATION_REVOKE_FORBIDDEN);
      if (!input.invitationId.trim()) return failure(INVITATION_NOT_PENDING);
      const allowedRoles = (["admin", "member"] as const).filter(role =>
        dependencies.authorization.canInviteRole({ context: input.context, role })
      );
      if (allowedRoles.length === 0) return failure(INVITATION_REVOKE_FORBIDDEN);
      const revoked = await dependencies.repository.revokePending({
        correlationId: input.correlationId,
        organizationId: input.context.organizationId,
        invitationId: input.invitationId,
        revokedBy: input.context.actorId,
        allowedRoles
      });
      if (!revoked.ok) return failure(revoked.error);
      return revoked.value ? success(undefined) : failure(INVITATION_NOT_PENDING);
    }
  };
}

export function invitationTokenDigest(token: string): string {
  return digestInvitationToken(token);
}
