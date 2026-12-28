import { describe, expect, it } from "vitest";
import {
  authorizeOrganizationAction,
  canChangeOrganizationMemberRole,
  canInviteOrganizationRole,
  canRemoveOrganizationMember,
  canTransferOrganizationOwnership
} from "../src/authorization.js";
import type { OrganizationAuthorizationContext } from "../src/contracts.js";

function context(role: OrganizationAuthorizationContext["role"]): OrganizationAuthorizationContext {
  return { organizationId: "org-1", actorId: "actor-1", role };
}

describe("Organization authorization policy", () => {
  it("allows Members to read organization metadata but not administer it", () => {
    const member = context("member");
    expect(authorizeOrganizationAction(member, "read")).toBe(true);
    for (const action of [
      "manage-settings",
      "manage-members",
      "manage-connections",
      "create-workspace",
      "administer-workspace",
      "transfer-ownership",
      "delete-organization"
    ] as const) {
      expect(authorizeOrganizationAction(member, action)).toBe(false);
    }
  });

  it("allows Admins to manage organization and workspace administration but not owner-only operations", () => {
    const admin = context("admin");
    for (const action of [
      "read",
      "manage-settings",
      "manage-members",
      "manage-connections",
      "create-workspace",
      "administer-workspace"
    ] as const) {
      expect(authorizeOrganizationAction(admin, action)).toBe(true);
    }
    expect(authorizeOrganizationAction(admin, "transfer-ownership")).toBe(false);
    expect(authorizeOrganizationAction(admin, "delete-organization")).toBe(false);
  });

  it("reserves ownership transfer and organization deletion for the current Owner", () => {
    const owner = context("owner");
    expect(canTransferOrganizationOwnership(owner)).toBe(true);
    expect(authorizeOrganizationAction(owner, "transfer-ownership")).toBe(true);
    expect(authorizeOrganizationAction(owner, "delete-organization")).toBe(true);
    expect(canTransferOrganizationOwnership(context(null))).toBe(false);
  });

  it("allows Admins to invite Members, while only Owners can invite Admins", () => {
    expect(canInviteOrganizationRole(context("admin"), "member")).toBe(true);
    expect(canInviteOrganizationRole(context("admin"), "admin")).toBe(false);
    expect(canInviteOrganizationRole(context("owner"), "member")).toBe(true);
    expect(canInviteOrganizationRole(context("owner"), "admin")).toBe(true);
    expect(canInviteOrganizationRole(context("member"), "member")).toBe(false);
    expect(canInviteOrganizationRole(context(null), "member")).toBe(false);
  });

  it("allows only Owners to change organization roles and never changes the Owner directly", () => {
    expect(canChangeOrganizationMemberRole(context("owner"), "member", "admin")).toBe(true);
    expect(canChangeOrganizationMemberRole(context("owner"), "admin", "member")).toBe(true);
    expect(canChangeOrganizationMemberRole(context("owner"), "owner", "member")).toBe(false);
    expect(canChangeOrganizationMemberRole(context("owner"), "member", "owner")).toBe(false);
    expect(canChangeOrganizationMemberRole(context("admin"), "member", "admin")).toBe(false);
    expect(canChangeOrganizationMemberRole(context("member"), "member", "admin")).toBe(false);
  });

  it("prevents removal of the Owner and limits Admin removal to Members", () => {
    expect(canRemoveOrganizationMember(context("admin"), "member")).toBe(true);
    expect(canRemoveOrganizationMember(context("admin"), "admin")).toBe(false);
    expect(canRemoveOrganizationMember(context("admin"), "owner")).toBe(false);
    expect(canRemoveOrganizationMember(context("owner"), "admin")).toBe(true);
    expect(canRemoveOrganizationMember(context("owner"), "member")).toBe(true);
    expect(canRemoveOrganizationMember(context("owner"), "owner")).toBe(false);
  });
});
