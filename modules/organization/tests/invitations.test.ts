import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { SecretCiphertextEnvelope, SecretEncryptionPort } from "@repo/core/client";
import type {
  OrganizationAuthorizationPort,
  OrganizationInvitationAcceptance,
  OrganizationInvitationCreateInput,
  OrganizationInvitationRepositoryPort
} from "../src/contracts.js";
import {
  createInvitationToken,
  createOrganizationInvitationService,
  invitationTokenDigest
} from "../src/invitations.js";

const context = {
  organizationId: "organization-1",
  actorId: "owner-1",
  role: "owner" as const
};
const issuedAt = new Date("2026-12-14T10:00:00.000Z");

function setup(
  role: "owner" | "admin" | "member" | null = "owner",
  overrides: {
    readonly now?: () => Date;
    readonly generateToken?: () => { readonly token: string; readonly tokenHash: string };
    readonly deliveryEncryption?: SecretEncryptionPort;
  } = {}
) {
  let createInput: OrganizationInvitationCreateInput | undefined;
  const acceptance: OrganizationInvitationAcceptance = {
    kind: "accepted",
    organizationId: "organization-1",
    role: "member"
  };
  const repository: OrganizationInvitationRepositoryPort = {
    createOrReplacePending: vi.fn(async (input) => {
      createInput = input;
      return success({ id: "invitation-1" });
    }),
    acceptPending: vi.fn(async () => success(acceptance)),
    expirePending: vi.fn(async () => success(0)),
    revokePending: vi.fn(async () => success(true))
  };
  const authorization: OrganizationAuthorizationPort = {
    authorize: vi.fn(({ context: actor }) => actor.role === "owner" || actor.role === "admin"),
    canInviteRole: vi.fn(({ context: actor, role: target }) =>
      actor.role === "owner" || (actor.role === "admin" && target === "member")
    ),
    canChangeMemberRole: vi.fn(() => false),
    canRemoveMember: vi.fn(() => false),
    canTransferOwnership: vi.fn(() => false)
  };
  const service = createOrganizationInvitationService({
    authorization,
    repository,
    now: overrides.now ?? (() => issuedAt),
    generateToken: overrides.generateToken ?? (() => ({
      token: "A".repeat(43),
      tokenHash: invitationTokenDigest("A".repeat(43))
    })),
    ...(overrides.deliveryEncryption ? { deliveryEncryption: overrides.deliveryEncryption } : {})
  });
  return { service, repository, authorization, getCreateInput: () => createInput, role };
}

describe("Organization invitation service", () => {
  it("queues an authenticated encrypted payload and omits the bearer token from the receipt", async () => {
    const envelope: SecretCiphertextEnvelope = { formatVersion: 1, algorithm: "AES-256-GCM", keyId: "test-key", nonce: "AAAAAAAAAAAAAAAA", authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA", ciphertext: "encrypted" };
    const encryption: SecretEncryptionPort = { encrypt: vi.fn(async () => success(envelope)), decrypt: vi.fn(async () => success("")), rewrap: vi.fn(async () => success(envelope)) };
    const { service, getCreateInput } = setup("owner", { deliveryEncryption: encryption });
    const result = await service.create({
      correlationId: "invitation-request", context, email: "Person@Example.com", role: "member" });
    expect(result).toMatchObject({ ok: true, value: { deliveryQueued: true, invitationId: expect.any(String) } });
    if (result.ok) expect(result.value).not.toHaveProperty("token");
    expect(encryption.encrypt).toHaveBeenCalledWith(expect.objectContaining({ plaintext: JSON.stringify({ recipientEmail: "person@example.com", invitationToken: "A".repeat(43) }), context: expect.objectContaining({ purpose: "invitation-delivery", tenantId: "organization-1", resourceType: "organization-invitation", expiresAt: "2026-12-21T10:00:00.000Z" }) }));
    expect(getCreateInput()).toMatchObject({ id: expect.any(String), deliveryEnvelope: envelope });
  });

  it("normalizes email, persists only the token digest and applies a seven-day expiry", async () => {
    const { service, repository, getCreateInput } = setup();
    const result = await service.create({
      correlationId: "invitation-request",
      context,
      email: "  Person@Example.COM ",
      role: "member"
    });
    expect(result).toEqual(success({
      invitationId: "invitation-1",
      normalizedEmail: "person@example.com",
      role: "member",
      expiresAt: "2026-12-21T10:00:00.000Z",
      token: "A".repeat(43),
      deliveryQueued: false
    }));
    expect(getCreateInput()).toMatchObject({
      organizationId: "organization-1",
      normalizedEmail: "person@example.com",
      role: "member",
      tokenHash: invitationTokenDigest("A".repeat(43)),
      invitedBy: "owner-1",
      createdAt: issuedAt,
      expiresAt: new Date("2026-12-21T10:00:00.000Z")
    });
    expect(repository.createOrReplacePending).toHaveBeenCalledTimes(1);
  });

  it("does not allow an Organization Admin to invite another Admin", async () => {
    const { service, repository } = setup("admin");
    await expect(service.create({
      correlationId: "invitation-request",
      context: { ...context, role: "admin" },
      email: "admin@example.com",
      role: "admin"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_INVITATION_FORBIDDEN" }
    });
    expect(repository.createOrReplacePending).not.toHaveBeenCalled();
  });

  it("rejects invalid or unnormalized email input before persistence", async () => {
    const { service, repository } = setup();
    await expect(service.create({
      correlationId: "invitation-request",
      context,
      email: "not-an-email",
      role: "member"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_INVITATION_EMAIL" }
    });
    expect(repository.createOrReplacePending).not.toHaveBeenCalled();
  });

  it("requires a verified email before accepting a bearer token", async () => {
    const { service, repository } = setup();
    await expect(service.accept({
      correlationId: "invitation-request",
      token: "A".repeat(43),
      userId: "invitee-1",
      verifiedEmail: "person@example.com",
      emailVerified: false
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_INVITATION_INVALID" }
    });
    expect(repository.acceptPending).not.toHaveBeenCalled();
  });

  it("hashes the bearer token before repository acceptance", async () => {
    const { service, repository } = setup();
    await expect(service.accept({
      correlationId: "invitation-request",
      token: "A".repeat(43),
      userId: "invitee-1",
      verifiedEmail: "PERSON@example.com",
      emailVerified: true
    })).resolves.toEqual(success({
      organizationId: "organization-1",
      role: "member"
    }));
    expect(repository.acceptPending).toHaveBeenCalledWith({
      tokenHash: invitationTokenDigest("A".repeat(43)),
      normalizedEmail: "person@example.com",
      userId: "invitee-1",
      correlationId: "invitation-request"
    });
    expect(repository.acceptPending).toHaveBeenCalledWith(expect.objectContaining({
      tokenHash: expect.not.stringMatching(/^A{43}$/)
    }));
  });

  it("maps expired and existing-membership acceptance outcomes to distinct failures", async () => {
    const expired = setup();
    vi.mocked(expired.repository.acceptPending).mockResolvedValue(success({ kind: "expired" }));
    await expect(expired.service.accept({
      correlationId: "invitation-request",
      correlationId: "invitation-request",
      token: "A".repeat(43),
      userId: "invitee-1",
      verifiedEmail: "person@example.com",
      emailVerified: true
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_INVITATION_EXPIRED" }
    });

    const existing = setup();
    vi.mocked(existing.repository.acceptPending).mockResolvedValue(success({ kind: "already-member" }));
    await expect(existing.service.accept({
      correlationId: "invitation-request",
      correlationId: "invitation-request",
      token: "A".repeat(43),
      userId: "invitee-1",
      verifiedEmail: "person@example.com",
      emailVerified: true
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBERSHIP_ALREADY_EXISTS" }
    });
  });

  it("only allows Organization administrators to revoke pending invitations", async () => {
    const { service, repository } = setup("member");
    await expect(service.revoke({
      correlationId: "invitation-request",
      context: { ...context, role: "member" },
      invitationId: "invitation-1"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_INVITATION_REVOKE_FORBIDDEN" }
    });
    expect(repository.revokePending).not.toHaveBeenCalled();
  });

  it("limits an Organization Admin to revoking Member invitations", async () => {
    const { service, repository } = setup("admin");
    await expect(service.revoke({
      correlationId: "invitation-request",
      context: { ...context, role: "admin" },
      invitationId: "invitation-1"
    })).resolves.toEqual(success(undefined));
    expect(repository.revokePending).toHaveBeenCalledWith({
      organizationId: "organization-1",
      invitationId: "invitation-1",
      revokedBy: "owner-1",
      correlationId: "invitation-request",
      allowedRoles: ["member"]
    });
  });

  it("rejects an invalid clock before generating or persisting an invitation", async () => {
    const { service, repository } = setup("owner", { now: () => new Date(Number.NaN) });
    await expect(service.create({
      correlationId: "invitation-request",
      context,
      email: "person@example.com",
      role: "member"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_INVITATION_CLOCK_UNAVAILABLE", retryable: true }
    });
    expect(repository.createOrReplacePending).not.toHaveBeenCalled();
  });

  it.each([
    { name: "malformed bearer token", token: "short", tokenHash: "b".repeat(64) },
    { name: "malformed digest", token: "A".repeat(43), tokenHash: "invalid" },
    { name: "mismatched digest", token: "A".repeat(43), tokenHash: "b".repeat(64) }
  ])("rejects a $name from the token generator before persistence", async generated => {
    const { service, repository } = setup("owner", { generateToken: () => generated });
    await expect(service.create({
      correlationId: "invitation-request",
      context,
      email: "person@example.com",
      role: "member"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_INVITATION_TOKEN_GENERATION_FAILED", retryable: true }
    });
    expect(repository.createOrReplacePending).not.toHaveBeenCalled();
  });

  it("converts a thrown token generator into a safe issuance failure", async () => {
    const { service, repository } = setup("owner", {
      generateToken: () => { throw new Error("entropy source unavailable"); }
    });
    await expect(service.create({
      correlationId: "invitation-request",
      context,
      email: "person@example.com",
      role: "member"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_INVITATION_TOKEN_GENERATION_FAILED", retryable: true }
    });
    expect(repository.createOrReplacePending).not.toHaveBeenCalled();
  });

  it("generates a 256-bit URL-safe token and a lowercase SHA-256 digest", async () => {
    const generated = createInvitationToken();
    expect(generated.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generated.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(generated.tokenHash).toBe(invitationTokenDigest(generated.token));
  });
});
