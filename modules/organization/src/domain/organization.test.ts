import { describe, expect, it } from "vitest";
import {
  organizationDomain,
  type OrganizationMembership,
} from "./organization.js";

const createdAt = "2026-12-07T08:00:00.000Z";
const expiresAt = "2026-12-14T08:00:00.000Z";

function membership(
  userId: string,
  role: OrganizationMembership["role"],
): OrganizationMembership {
  return {
    organizationId: "org-1" as OrganizationMembership["organizationId"],
    userId,
    role,
    status: "active",
    joinedAt: createdAt,
  };
}

describe("organization domain", () => {
  it("creates an organization with exactly one initial owner", () => {
    expect(organizationDomain.create({
      id: "org-1",
      name: "  Acme  ",
      ownerUserId: "user-1",
      createdAt,
    })).toMatchObject({
      ok: true,
      value: {
        organization: { id: "org-1", name: "Acme" },
        ownerMembership: { userId: "user-1", role: "owner", status: "active" },
      },
    });
  });

  it("allows active organization members to read but restricts administration", () => {
    expect(organizationDomain.authorize(membership("member-1", "member"), "organization.read")).toBe(true);
    expect(organizationDomain.authorize(membership("member-1", "member"), "organization.create_workspace")).toBe(false);
    expect(organizationDomain.authorize(membership("admin-1", "admin"), "organization.delete")).toBe(false);
    expect(organizationDomain.authorize(membership("owner-1", "owner"), "organization.delete")).toBe(true);
    expect(organizationDomain.authorize({
      ...membership("suspended-1", "owner"),
      status: "suspended",
    }, "organization.delete")).toBe(false);
  });

  it("allows administrators to change or suspend non-owner memberships", () => {
    const admin = membership("admin-1", "admin");
    const member = membership("member-1", "member");
    expect(organizationDomain.changeMemberRole({
      actor: admin,
      target: member,
      nextRole: "admin",
    })).toMatchObject({ ok: true, value: { userId: "member-1", role: "admin" } });
    expect(organizationDomain.removeMember({
      actor: admin,
      target: member,
    })).toMatchObject({ ok: true, value: { userId: "member-1", status: "suspended" } });
    expect(organizationDomain.changeMemberRole({
      actor: admin,
      target: membership("owner-1", "owner"),
      nextRole: "member",
    })).toEqual({
      ok: false,
      error: { code: "organization.member_not_manageable" },
    });
  });

  it("creates invitations for admin/member only and normalizes email", () => {
    const invitation = organizationDomain.createInvitation({
      id: "invite-1",
      organizationId: "org-1" as OrganizationMembership["organizationId"],
      email: " PERSON@Example.Test ",
      role: "member",
      actor: membership("owner-1", "owner"),
      createdAt,
      expiresAt,
    });
    expect(invitation).toMatchObject({
      ok: true,
      value: { email: "person@example.test", role: "member", status: "pending" },
    });
    expect(organizationDomain.createInvitation({
      id: "invite-2",
      organizationId: "org-1" as OrganizationMembership["organizationId"],
      email: "person@example.test",
      role: "owner",
      actor: membership("owner-1", "owner"),
      createdAt,
      expiresAt,
    })).toMatchObject({ ok: false, error: { code: "organization.invalid_invitation" } });
  });

  it("accepts an invitation only for its intended email and before expiry", () => {
    const created = organizationDomain.createInvitation({
      id: "invite-1",
      organizationId: "org-1" as OrganizationMembership["organizationId"],
      email: "person@example.test",
      role: "admin",
      actor: membership("owner-1", "owner"),
      createdAt,
      expiresAt,
    });
    if (!created.ok) throw new Error("Invitation fixture creation failed.");
    expect(organizationDomain.acceptInvitation({
      invitation: created.value,
      userId: "user-2",
      email: "other@example.test",
      acceptedAt: "2026-12-08T08:00:00.000Z",
    })).toMatchObject({ ok: false, error: { code: "organization.invitation_email_mismatch" } });
    expect(organizationDomain.acceptInvitation({
      invitation: created.value,
      userId: "user-2",
      email: "PERSON@example.test",
      acceptedAt: "2026-12-08T08:00:00.000Z",
    })).toMatchObject({ ok: true, value: { userId: "user-2", role: "admin" } });
  });

  it("allows an organization admin to revoke a pending invitation", () => {
    const invitation = organizationDomain.createInvitation({
      id: "invite-revoke",
      organizationId: "org-1" as OrganizationMembership["organizationId"],
      email: "person@example.test",
      role: "member",
      actor: membership("owner-1", "owner"),
      createdAt,
      expiresAt,
    });
    if (!invitation.ok) throw new Error("Invitation fixture creation failed.");
    expect(organizationDomain.revokeInvitation({
      invitation: invitation.value,
      actor: membership("admin-1", "admin"),
      revokedAt: "2026-12-08T08:00:00.000Z",
    })).toMatchObject({ ok: true, value: { status: "revoked" } });
  });

  it("transfers ownership and demotes the former owner to admin", () => {
    expect(organizationDomain.transferOwnership({
      actor: membership("owner-1", "owner"),
      target: membership("member-1", "member"),
      transferredAt: "2026-12-08T08:00:00.000Z",
    })).toMatchObject({
      ok: true,
      value: {
        formerOwner: { userId: "owner-1", role: "admin" },
        newOwner: { userId: "member-1", role: "owner" },
      },
    });
  });
});
