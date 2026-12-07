import { describe, expect, it } from "vitest";
import {
  workspaceDomain,
  type OrganizationMembershipContext,
  type WorkspaceMembership,
} from "./workspace.js";

const createdAt = "2026-12-07T08:00:00.000Z";
const expiresAt = "2026-12-14T08:00:00.000Z";
const workspaceId = "workspace-1" as WorkspaceMembership["workspaceId"];

function membership(
  userId: string,
  role: WorkspaceMembership["role"],
): WorkspaceMembership {
  return {
    workspaceId,
    organizationId: "org-1",
    userId,
    role,
    status: "active",
    joinedAt: createdAt,
  };
}

function organizationMembership(
  userId: string,
  options: {
    status?: OrganizationMembershipContext["status"];
    canCreateWorkspace?: boolean;
    organizationId?: string;
  } = {},
): OrganizationMembershipContext {
  return {
    organizationId: options.organizationId ?? "org-1",
    userId,
    status: options.status ?? "active",
    canCreateWorkspace: options.canCreateWorkspace ?? false,
  };
}

describe("workspace domain", () => {
  it("requires an active organization membership to create a workspace", () => {
    expect(workspaceDomain.create({
      id: "workspace-1",
      organizationId: "org-1",
      name: "Studio",
      actorUserId: "user-1",
      initialAdminUserId: "user-1",
      organizationMembership: organizationMembership("user-1", {
        status: "suspended",
        canCreateWorkspace: true,
      }),
      createdAt,
    })).toEqual({
      ok: false,
      error: { code: "workspace.organization_membership_required" },
    });
  });

  it("requires organization.create_workspace authorization to create a workspace", () => {
    expect(workspaceDomain.create({
      id: "workspace-2",
      organizationId: "org-1",
      name: "Studio",
      actorUserId: "user-1",
      initialAdminUserId: "user-1",
      organizationMembership: organizationMembership("user-1"),
      createdAt,
    })).toEqual({
      ok: false,
      error: { code: "workspace.organization_action_forbidden" },
    });

    expect(workspaceDomain.create({
      id: "workspace-3",
      organizationId: "org-1",
      name: "Studio",
      actorUserId: "user-1",
      initialAdminUserId: "different-user",
      organizationMembership: organizationMembership("user-1", {
        canCreateWorkspace: true,
      }),
      createdAt,
    })).toEqual({
      ok: false,
      error: { code: "workspace.invalid_actor" },
    });

    expect(workspaceDomain.create({
      id: "workspace-4",
      organizationId: "org-1",
      name: "Studio",
      actorUserId: "user-1",
      initialAdminUserId: "user-1",
      organizationMembership: organizationMembership("user-1", {
        canCreateWorkspace: true,
      }),
      createdAt,
    })).toMatchObject({
      ok: true,
      value: {
        workspace: { id: "workspace-4", organizationId: "org-1" },
        initialAdminMembership: { userId: "user-1", role: "admin" },
      },
    });
  });

  it("enforces admin, editor, and viewer action boundaries", () => {
    const editor = membership("editor-1", "editor");
    const viewer = membership("viewer-1", "viewer");
    expect(workspaceDomain.authorize(
      editor,
      organizationMembership("editor-1"),
      "project.edit",
    )).toBe(true);
    expect(workspaceDomain.authorize(
      editor,
      organizationMembership("editor-1"),
      "project.delete",
    )).toBe(false);
    expect(workspaceDomain.authorize(
      viewer,
      organizationMembership("viewer-1"),
      "project.read",
    )).toBe(true);
    expect(workspaceDomain.authorize(
      viewer,
      organizationMembership("viewer-1"),
      "project.edit",
    )).toBe(false);
  });

  it("requires both active organization and workspace membership for project access", () => {
    const admin = membership("org-owner-1", "admin");
    expect(workspaceDomain.resolveProjectAccess({
      workspaceId,
      organizationId: "org-1",
      userId: "org-owner-1",
      organizationMembership: organizationMembership("org-owner-1", {
        status: "suspended",
      }),
      membership: admin,
      action: "project.read",
    })).toEqual({
      allowed: false,
      reasonCode: "organization_membership_required",
    });

    expect(workspaceDomain.resolveProjectAccess({
      workspaceId,
      organizationId: "org-1",
      userId: "org-owner-1",
      organizationMembership: organizationMembership("org-owner-1"),
      membership: null,
      action: "project.read",
    })).toEqual({
      allowed: false,
      reasonCode: "workspace_membership_required",
    });
  });

  it("does not grant workspace access from an organization role alone", () => {
    expect(workspaceDomain.resolveProjectAccess({
      workspaceId,
      organizationId: "org-1",
      userId: "org-admin-1",
      organizationMembership: organizationMembership("org-admin-1"),
      membership: null,
      action: "project.read",
    })).toMatchObject({ allowed: false, reasonCode: "workspace_membership_required" });
  });

  it("rejects a membership from a different workspace or organization", () => {
    const editor = membership("editor-1", "editor");
    expect(workspaceDomain.resolveProjectAccess({
      workspaceId: "workspace-other" as WorkspaceMembership["workspaceId"],
      organizationId: "org-1",
      userId: "editor-1",
      organizationMembership: organizationMembership("editor-1"),
      membership: editor,
      action: "project.read",
    })).toEqual({
      allowed: false,
      reasonCode: "workspace_membership_required",
    });
    expect(workspaceDomain.resolveProjectAccess({
      workspaceId,
      organizationId: "org-other",
      userId: "editor-1",
      organizationMembership: organizationMembership("editor-1", {
        organizationId: "org-other",
      }),
      membership: editor,
      action: "project.read",
    })).toEqual({
      allowed: false,
      reasonCode: "workspace_membership_required",
    });
  });

  it("prevents removal or demotion of the last active workspace admin", () => {
    const actor = membership("admin-1", "admin");
    const target = membership("admin-2", "admin");
    expect(workspaceDomain.changeMemberRole({
      actor,
      target,
      nextRole: "editor",
      activeAdminCount: 1,
    })).toEqual({ ok: false, error: { code: "workspace.last_admin" } });
    expect(workspaceDomain.removeMember({
      actor,
      target,
      activeAdminCount: 1,
    })).toEqual({ ok: false, error: { code: "workspace.last_admin" } });
  });

  it("requires organization membership and matching email to accept a workspace invitation", () => {
    const invitation = workspaceDomain.createInvitation({
      id: "invite-1",
      workspaceId,
      organizationId: "org-1",
      email: "person@example.test",
      role: "viewer",
      actor: membership("admin-1", "admin"),
      organizationMembership: organizationMembership("admin-1"),
      createdAt,
      expiresAt,
    });
    if (!invitation.ok) throw new Error("Invitation fixture creation failed.");

    expect(workspaceDomain.acceptInvitation({
      invitation: invitation.value,
      userId: "user-2",
      email: "person@example.test",
      organizationMembership: organizationMembership("user-2", { status: "suspended" }),
      acceptedAt: "2026-12-08T08:00:00.000Z",
    })).toEqual({
      ok: false,
      error: { code: "workspace.organization_membership_required" },
    });
    expect(workspaceDomain.acceptInvitation({
      invitation: invitation.value,
      userId: "user-2",
      email: "wrong@example.test",
      organizationMembership: organizationMembership("user-2"),
      acceptedAt: "2026-12-08T08:00:00.000Z",
    })).toMatchObject({
      ok: false,
      error: { code: "workspace.invitation_email_mismatch" },
    });
    expect(workspaceDomain.acceptInvitation({
      invitation: invitation.value,
      userId: "user-2",
      email: "PERSON@example.test",
      organizationMembership: organizationMembership("user-2"),
      acceptedAt: "2026-12-08T08:00:00.000Z",
    })).toMatchObject({
      ok: true,
      value: { userId: "user-2", role: "viewer", status: "active" },
    });
  });

  it("allows a workspace admin to revoke a pending invitation", () => {
    const invitation = workspaceDomain.createInvitation({
      id: "invite-revoke",
      workspaceId,
      organizationId: "org-1",
      email: "person@example.test",
      role: "viewer",
      actor: membership("admin-1", "admin"),
      organizationMembership: organizationMembership("admin-1"),
      createdAt,
      expiresAt,
    });
    if (!invitation.ok) throw new Error("Invitation fixture creation failed.");
    expect(workspaceDomain.revokeInvitation({
      invitation: invitation.value,
      actor: membership("admin-1", "admin"),
      organizationMembership: organizationMembership("admin-1"),
      revokedAt: "2026-12-08T08:00:00.000Z",
    })).toMatchObject({ ok: true, value: { status: "revoked" } });
  });

  it("applies workspace role changes to project access", () => {
    const editor = membership("editor-1", "editor");
    const admin = membership("admin-1", "admin");
    expect(workspaceDomain.resolveProjectAccess({
      workspaceId,
      organizationId: "org-1",
      userId: "editor-1",
      organizationMembership: organizationMembership("editor-1"),
      membership: editor,
      action: "project.edit",
    })).toEqual({ allowed: true, role: "editor" });

    const changed = workspaceDomain.changeMemberRole({
      actor: admin,
      target: editor,
      nextRole: "viewer",
      activeAdminCount: 1,
    });
    expect(changed).toMatchObject({ ok: true, value: { role: "viewer" } });
    if (!changed.ok) return;

    expect(workspaceDomain.resolveProjectAccess({
      workspaceId,
      organizationId: "org-1",
      userId: "editor-1",
      organizationMembership: organizationMembership("editor-1"),
      membership: changed.value,
      action: "project.edit",
    })).toEqual({
      allowed: false,
      reasonCode: "project_action_forbidden",
    });
  });
});
