import { createHash, randomBytes, randomUUID } from "node:crypto";
import { failure, success } from "@repo/core/client";
import type { ApplicationError, Result, SecretEncryptionPort } from "@repo/core/client";
import type {
  WorkspaceAuthorizationPort,
  WorkspaceInvitationPort,
  WorkspaceInvitationReceipt,
  WorkspaceInvitationRepositoryPort,
  WorkspaceRole
} from "./contracts.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

const CLOCK_UNAVAILABLE: ApplicationError = {
  code: "WORKSPACE_INVITATION_CLOCK_UNAVAILABLE",
  message: "An invitation expiry could not be calculated safely.",
  retryable: true
};
const TOKEN_GENERATION_FAILED: ApplicationError = {
  code: "WORKSPACE_INVITATION_TOKEN_GENERATION_FAILED",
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

function normalizeEmail(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  return normalized.length > 0 && normalized.length <= 320 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
    ? normalized
    : null;
}

function createToken(): { readonly token: string; readonly tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: createHash("sha256").update(token, "utf8").digest("hex")
  };
}

function digestToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

const INVALID: ApplicationError = {
  code: "WORKSPACE_INVITATION_INVALID",
  message: "The invitation is invalid, expired, revoked, or does not match the verified account email.",
  retryable: false
};
const FORBIDDEN: ApplicationError = {
  code: "WORKSPACE_INVITATION_FORBIDDEN",
  message: "The current Organization or Workspace role cannot issue this invitation.",
  retryable: false
};
const EXPIRED: ApplicationError = {
  code: "WORKSPACE_INVITATION_EXPIRED",
  message: "The invitation has expired.",
  retryable: false
};
const ALREADY_MEMBER: ApplicationError = {
  code: "WORKSPACE_MEMBERSHIP_ALREADY_EXISTS",
  message: "The verified account is already a member of this Workspace.",
  retryable: false
};
const NOT_PENDING: ApplicationError = {
  code: "WORKSPACE_INVITATION_NOT_PENDING",
  message: "The invitation is no longer pending.",
  retryable: false
};

export interface WorkspaceInvitationServiceDependencies {
  readonly authorization: WorkspaceAuthorizationPort;
  readonly repository: WorkspaceInvitationRepositoryPort;
  readonly now?: () => Date;
  readonly generateToken?: () => { readonly token: string; readonly tokenHash: string };
  readonly deliveryEncryption?: SecretEncryptionPort;
}

export function createWorkspaceInvitationService(
  dependencies: WorkspaceInvitationServiceDependencies
): WorkspaceInvitationPort {
  const now = dependencies.now ?? (() => new Date());
  const generateToken = dependencies.generateToken ?? createToken;

  return {
    async create(input): Promise<Result<WorkspaceInvitationReceipt>> {
      const email = normalizeEmail(input.email);
      if (!email) return failure({
        code: "INVALID_WORKSPACE_INVITATION_EMAIL",
        message: "A valid email address is required for an invitation.",
        retryable: false
      });
      if (!input.workspaceId.trim() || !input.organizationId.trim() ||
        !input.actorId.trim() ||
        !dependencies.authorization.canInviteRole({
          context: input.context,
          role: input.role
        })) return failure(FORBIDDEN);

      const times = resolveInvitationTimes(now);
      if (!times) return failure(CLOCK_UNAVAILABLE);

      let token: { readonly token: string; readonly tokenHash: string };
      try {
        const generated = generateToken();
        if (
          !generated ||
          typeof generated.token !== "string" ||
          !/^[A-Za-z0-9_-]{43}$/.test(generated.token) ||
          typeof generated.tokenHash !== "string" ||
          !/^[0-9a-f]{64}$/.test(generated.tokenHash) ||
          generated.tokenHash !== digestToken(generated.token)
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
          plaintext: JSON.stringify({ recipientEmail: email, invitationToken: token.token }),
          context: { purpose: "invitation-delivery", tenantId: input.organizationId, resourceType: "workspace-invitation", resourceId: invitationId, expiresAt: times.expiresAt.toISOString() }
          });
        } catch {
          return failure({ code: "WORKSPACE_INVITATION_ENCRYPTION_FAILED", message: "The invitation delivery payload could not be encrypted.", retryable: true });
        }
        if (!encrypted.ok) return failure(encrypted.error);
        deliveryEnvelope = encrypted.value;
      }
      const created = await dependencies.repository.createOrReplacePending({
        correlationId: input.correlationId,
        id: invitationId,
        ...(deliveryEnvelope ? { deliveryEnvelope } : {}),
        workspaceId: input.workspaceId,
        organizationId: input.organizationId,
        normalizedEmail: email,
        role: input.role,
        tokenHash: token.tokenHash,
        invitedBy: input.actorId,
        createdAt: times.issuedAt,
        expiresAt: times.expiresAt
      });
      if (!created.ok) return failure(created.error);
      return success({
        invitationId: created.value.id,
        workspaceId: input.workspaceId,
        normalizedEmail: email,
        role: input.role,
        expiresAt: times.expiresAt.toISOString(),
        deliveryQueued: !!deliveryEnvelope,
        ...(!deliveryEnvelope ? { token: token.token } : {})
      });
    },

    async accept(input) {
      if (!input.emailVerified || !input.userId.trim() ||
        typeof input.token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(input.token)) return failure(INVALID);
      const email = normalizeEmail(input.verifiedEmail);
      if (!email) return failure(INVALID);
      const accepted = await dependencies.repository.acceptPending({
        correlationId: input.correlationId,
        tokenHash: digestToken(input.token),
        normalizedEmail: email,
        userId: input.userId
      });
      if (!accepted.ok) return failure(accepted.error);
      switch (accepted.value.kind) {
        case "accepted":
          return success({
            workspaceId: accepted.value.workspaceId,
            organizationId: accepted.value.organizationId,
            role: accepted.value.role
          });
        case "expired":
          return failure(EXPIRED);
        case "already-member":
          return failure(ALREADY_MEMBER);
        case "invalid":
          return failure(INVALID);
      }
    },

    async revoke(input) {
      if (!input.workspaceId.trim() || !input.actorId.trim() || !input.invitationId.trim() ||
        !dependencies.authorization.authorize({
          context: input.context,
          action: "manage-workspace-members"
        })) return failure(FORBIDDEN);
      const allowedRoles = (["admin", "editor", "viewer"] as const).filter(role =>
        dependencies.authorization.canInviteRole({ context: input.context, role })
      );
      if (allowedRoles.length === 0) return failure(FORBIDDEN);
      const revoked = await dependencies.repository.revokePending({
        correlationId: input.correlationId,
        workspaceId: input.workspaceId,
        invitationId: input.invitationId,
        revokedBy: input.actorId,
        allowedRoles
      });
      if (!revoked.ok) return failure(revoked.error);
      return revoked.value ? success(undefined) : failure(NOT_PENDING);
    }
  };
}
