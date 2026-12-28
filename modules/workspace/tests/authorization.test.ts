import { describe, expect, it } from "vitest";
import {
  authorizeWorkspaceAction,
  canAssignWorkspaceRole,
  canInviteWorkspaceRole
} from "../src/authorization.js";
import type { WorkspaceAuthorizationContext } from "../src/contracts.js";

function context(
  role: WorkspaceAuthorizationContext["role"],
  organizationAdministrator = false,
  organizationMember = true
): WorkspaceAuthorizationContext {
  return { organizationMember, organizationAdministrator, role };
}

describe("Workspace authorization policy", () => {
  it("grants Workspace Admin the complete Workspace action set", () => {
    const admin = context("admin");
    for (const action of [
      "read-workspace-metadata",
      "read-project",
      "create-project",
      "edit-project",
      "delete-project",
      "validate-assembly",
      "build-assembly",
      "execute-assembly",
      "read-execution",
      "deploy",
      "manage-workspace-settings",
      "manage-workspace-members",
      "manage-workspace-integrations"
    ] as const) {
      expect(authorizeWorkspaceAction(admin, action)).toBe(true);
    }
  });

  it("allows Editors to author, validate, build and execute but not administer or deploy", () => {
    const editor = context("editor");
    for (const action of [
      "read-workspace-metadata",
      "read-project",
      "create-project",
      "edit-project",
      "validate-assembly",
      "build-assembly",
      "execute-assembly",
      "read-execution"
    ] as const) {
      expect(authorizeWorkspaceAction(editor, action)).toBe(true);
    }
    for (const action of [
      "delete-project",
      "deploy",
      "manage-workspace-settings",
      "manage-workspace-members",
      "manage-workspace-integrations"
    ] as const) {
      expect(authorizeWorkspaceAction(editor, action)).toBe(false);
    }
  });

  it("keeps Viewers read-only", () => {
    const viewer = context("viewer");
    expect(authorizeWorkspaceAction(viewer, "read-project")).toBe(true);
    expect(authorizeWorkspaceAction(viewer, "read-execution")).toBe(true);
    for (const action of [
      "create-project",
      "edit-project",
      "delete-project",
      "validate-assembly",
      "build-assembly",
      "execute-assembly",
      "deploy",
      "manage-workspace-settings",
      "manage-workspace-members"
    ] as const) {
      expect(authorizeWorkspaceAction(viewer, action)).toBe(false);
    }
  });

  it("allows Organization administrators to administer Workspace metadata without Project content access", () => {
    const organizationAdmin = context(null, true);
    expect(authorizeWorkspaceAction(organizationAdmin, "read-workspace-metadata")).toBe(true);
    expect(authorizeWorkspaceAction(organizationAdmin, "manage-workspace-settings")).toBe(true);
    expect(authorizeWorkspaceAction(organizationAdmin, "manage-workspace-members")).toBe(true);
    expect(authorizeWorkspaceAction(organizationAdmin, "read-project")).toBe(false);
    expect(authorizeWorkspaceAction(organizationAdmin, "read-execution")).toBe(false);
    expect(authorizeWorkspaceAction(organizationAdmin, "deploy")).toBe(false);
  });

  it("fails closed when workspace membership context is absent or inconsistent", () => {
    const nonMemberWithSpoofedAdminRole = context("admin", true, false);
    expect(authorizeWorkspaceAction(nonMemberWithSpoofedAdminRole, "read-workspace-metadata")).toBe(false);
    expect(authorizeWorkspaceAction(nonMemberWithSpoofedAdminRole, "read-project")).toBe(false);
    expect(authorizeWorkspaceAction(nonMemberWithSpoofedAdminRole, "manage-workspace-settings")).toBe(false);
    expect(authorizeWorkspaceAction(context(null), "read-project")).toBe(false);
  });

  it("limits Workspace Admin invitations to Editor and Viewer", () => {
    const admin = context("admin");
    expect(canInviteWorkspaceRole(admin, "editor")).toBe(true);
    expect(canInviteWorkspaceRole(admin, "viewer")).toBe(true);
    expect(canInviteWorkspaceRole(admin, "admin")).toBe(false);
    expect(canAssignWorkspaceRole(admin, "admin")).toBe(false);
  });

  it("allows Organization administrators to assign any Workspace role without granting them Project access", () => {
    const organizationAdmin = context(null, true);
    for (const role of ["admin", "editor", "viewer"] as const) {
      expect(canInviteWorkspaceRole(organizationAdmin, role)).toBe(true);
      expect(canAssignWorkspaceRole(organizationAdmin, role)).toBe(true);
    }
    expect(authorizeWorkspaceAction(organizationAdmin, "read-project")).toBe(false);
  });
});
