import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { Result, SecretCiphertextEnvelope, SecretEncryptionPort } from "@repo/core/client";
import type {
  WorkspaceAuthorizationPort,
  WorkspaceInvitationAcceptance,
  WorkspaceInvitationCreateInput,
  WorkspaceInvitationRepositoryPort
} from "../src/contracts.js";
import { createWorkspaceInvitationService } from "../src/invitations.js";

const context = {
  organizationMember: true,
  organizationAdministrator: false,
  role: "admin" as const
};
const issuedAt = new Date("2026-12-16T10:00:00.000Z");

function setup(overrides: {
  readonly now?: () => Date;
  readonly generateToken?: () => { readonly token: string; readonly tokenHash: string };
  readonly deliveryEncryption?: SecretEncryptionPort;
} = {}) {
  let createInput: WorkspaceInvitationCreateInput | undefined;
  const repository: WorkspaceInvitationRepositoryPort = {
    createOrReplacePending: vi.fn(async (input) => {
      createInput = input;
      return success({ id: "workspace-invitation-1" });
    }),
    expirePending: vi.fn(async () => success(0)),
    acceptPending: vi.fn(async (): Promise<Result<WorkspaceInvitationAcceptance>> =>
      success({
        kind: "accepted",
        workspaceId: "workspace-1",
        organizationId: "organization-1",
        role: "editor"
      } satisfies WorkspaceInvitationAcceptance)
    ),
    revokePending: vi.fn(async () => success(true))
  };
  const authorization: WorkspaceAuthorizationPort = {
    authorize: vi.fn(({ context: actor, action }) =>
      actor.organizationMember && (
        action === "read-workspace-metadata" ||
        actor.organizationAdministrator ||
        actor.role === "admin"
      )
    ),
    canInviteRole: vi.fn(({ context: actor, role }) =>
      actor.organizationMember && (
        actor.organizationAdministrator ||
        (actor.role === "admin" && role !== "admin")
      )
    ),
    canAssignRole: vi.fn(({ context: actor, role }) =>
      actor.organizationMember && (
        actor.organizationAdministrator ||
        (actor.role === "admin" && role !== "admin")
      )
    )
  };
  const service = createWorkspaceInvitationService({
    authorization,
    repository,
    now: overrides.now ?? (() => issuedAt),
    generateToken: overrides.generateToken ?? (() => ({
      token: "T".repeat(43),
      tokenHash: createHash("sha256").update("T".repeat(43), "utf8").digest("hex")
    })),
    ...(overrides.deliveryEncryption ? { deliveryEncryption: overrides.deliveryEncryption } : {})
  });
  return { service, repository, authorization, getCreateInput: () => createInput };
}

describe("Workspace invitation service", () => {
  it("queues an authenticated encrypted payload and omits the bearer token from the receipt", async () => {
    const envelope: SecretCiphertextEnvelope = { formatVersion: 1, algorithm: "AES-256-GCM", keyId: "test-key", nonce: "AAAAAAAAAAAAAAAA", authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA", ciphertext: "encrypted" };
    const encryption: SecretEncryptionPort = { encrypt: vi.fn(async () => success(envelope)), decrypt: vi.fn(async () => success("")), rewrap: vi.fn(async () => success(envelope)) };
    const { service, getCreateInput } = setup({ deliveryEncryption: encryption });
    const result = await service.create({
      correlationId: "workspace-request", workspaceId: "workspace-1", organizationId: "organization-1", context, actorId: "workspace-admin-1", email: "Person@Example.com", role: "editor" });
    expect(result).toMatchObject({ ok: true, value: { deliveryQueued: true, invitationId: expect.any(String) } });
    if (result.ok) expect(result.value).not.toHaveProperty("token");
    expect(encryption.encrypt).toHaveBeenCalledWith(expect.objectContaining({ plaintext: JSON.stringify({ recipientEmail: "person@example.com", invitationToken: "T".repeat(43) }), context: expect.objectContaining({ purpose: "invitation-delivery", tenantId: "organization-1", resourceType: "workspace-invitation", expiresAt: "2026-12-23T10:00:00.000Z" }) }));
    expect(getCreateInput()).toMatchObject({ id: expect.any(String), deliveryEnvelope: envelope });
  });

  it("normalizes email and returns a one-time bearer token while persisting only its digest", async () => {
    const { service, repository, getCreateInput } = setup();
    await expect(service.create({
      correlationId: "workspace-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context,
      actorId: "workspace-admin-1",
      email: "  Person@Example.COM ",
      role: "editor"
    })).resolves.toEqual(success({
      invitationId: "workspace-invitation-1",
      workspaceId: "workspace-1",
      normalizedEmail: "person@example.com",
      role: "editor",
      expiresAt: "2026-12-23T10:00:00.000Z",
      token: "T".repeat(43),
      deliveryQueued: false
    }));
    expect(getCreateInput()).toMatchObject({
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      normalizedEmail: "person@example.com",
      role: "editor",
      tokenHash: createHash("sha256").update("T".repeat(43), "utf8").digest("hex"),
      invitedBy: "workspace-admin-1",
      createdAt: issuedAt,
      expiresAt: new Date("2026-12-23T10:00:00.000Z")
    });
    expect(repository.createOrReplacePending).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid clock before generating or persisting an invitation", async () => {
    const { service, repository } = setup({ now: () => new Date(Number.NaN) });
    await expect(service.create({
      correlationId: "workspace-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context,
      actorId: "workspace-admin-1",
      email: "person@example.com",
      role: "editor"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_CLOCK_UNAVAILABLE", retryable: true }
    });
    expect(repository.createOrReplacePending).not.toHaveBeenCalled();
  });

  it.each([
    { name: "malformed bearer token", token: "short", tokenHash: "c".repeat(64) },
    { name: "malformed digest", token: "T".repeat(43), tokenHash: "invalid" },
    { name: "mismatched digest", token: "T".repeat(43), tokenHash: "c".repeat(64) }
  ])("rejects a $name from the token generator before persistence", async generated => {
    const { service, repository } = setup({ generateToken: () => generated });
    await expect(service.create({
      correlationId: "workspace-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context,
      actorId: "workspace-admin-1",
      email: "person@example.com",
      role: "editor"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_TOKEN_GENERATION_FAILED", retryable: true }
    });
    expect(repository.createOrReplacePending).not.toHaveBeenCalled();
  });

  it("converts a thrown token generator into a safe issuance failure", async () => {
    const { service, repository } = setup({
      generateToken: () => { throw new Error("entropy source unavailable"); }
    });
    await expect(service.create({
      correlationId: "workspace-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context,
      actorId: "workspace-admin-1",
      email: "person@example.com",
      role: "editor"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_TOKEN_GENERATION_FAILED", retryable: true }
    });
    expect(repository.createOrReplacePending).not.toHaveBeenCalled();
  });

  it("does not let a Workspace Admin invite another Workspace Admin", async () => {
    const { service, repository } = setup();
    await expect(service.create({
      correlationId: "workspace-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context,
      actorId: "workspace-admin-1",
      email: "admin@example.com",
      role: "admin"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_FORBIDDEN" }
    });
    expect(repository.createOrReplacePending).not.toHaveBeenCalled();
  });

  it("requires a verified matching email before accepting a token", async () => {
    const { service, repository } = setup();
    await expect(service.accept({
      correlationId: "workspace-request",
      token: "T".repeat(43),
      userId: "invitee-1",
      verifiedEmail: "person@example.com",
      emailVerified: false
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_INVALID" }
    });
    expect(repository.acceptPending).not.toHaveBeenCalled();
  });

  it("hashes the token and returns the Workspace and Organization identity after acceptance", async () => {
    const { service, repository } = setup();
    await expect(service.accept({
      correlationId: "workspace-request",
      token: "T".repeat(43),
      userId: "invitee-1",
      verifiedEmail: "PERSON@example.com",
      emailVerified: true
    })).resolves.toEqual(success({
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      role: "editor"
    }));
    const call = vi.mocked(repository.acceptPending).mock.calls[0]?.[0];
    expect(call).toMatchObject({
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    });
    expect(call?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(call?.tokenHash).not.toBe("T".repeat(43));
  });

  it("maps expired and existing-member outcomes to distinct errors", async () => {
    const expired = setup();
    vi.mocked(expired.repository.acceptPending).mockResolvedValue(success({ kind: "expired" }));
    await expect(expired.service.accept({
      correlationId: "workspace-request",
      token: "T".repeat(43),
      userId: "invitee-1",
      verifiedEmail: "person@example.com",
      emailVerified: true
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_EXPIRED" }
    });

    const existing = setup();
    vi.mocked(existing.repository.acceptPending).mockResolvedValue(success({ kind: "already-member" }));
    await expect(existing.service.accept({
      correlationId: "workspace-request",
      token: "T".repeat(43),
      userId: "invitee-1",
      verifiedEmail: "person@example.com",
      emailVerified: true
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_MEMBERSHIP_ALREADY_EXISTS" }
    });
  });

  it("only permits Workspace administrators to revoke pending invitations", async () => {
    const { service, repository } = setup();
    await expect(service.revoke({
      correlationId: "workspace-request",
      workspaceId: "workspace-1",
      context: { organizationMember: true, organizationAdministrator: false, role: "viewer" },
      actorId: "viewer-1",
      invitationId: "workspace-invitation-1"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_FORBIDDEN" }
    });
    expect(repository.revokePending).not.toHaveBeenCalled();
  });

  it("limits a Workspace Admin to revoking Editor and Viewer invitations", async () => {
    const { service, repository } = setup();
    await expect(service.revoke({
      correlationId: "workspace-request",
      workspaceId: "workspace-1",
      context,
      actorId: "workspace-admin-1",
      invitationId: "workspace-invitation-1"
    })).resolves.toEqual(success(undefined));
    expect(repository.revokePending).toHaveBeenCalledWith({
      correlationId: "workspace-request",
      workspaceId: "workspace-1",
      invitationId: "workspace-invitation-1",
      revokedBy: "workspace-admin-1",
      allowedRoles: ["editor", "viewer"]
    });
  });
});
