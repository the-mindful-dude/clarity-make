import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { WorkspaceAuthorizationPort, WorkspaceMembershipRepositoryPort } from "../src/contracts.js";
import { createWorkspaceMembershipService } from "../src/memberships.js";

const workspaceAdmin = {
  organizationMember: true,
  organizationAdministrator: false,
  role: "admin" as const
};
const organizationAdmin = {
  organizationMember: true,
  organizationAdministrator: true,
  role: null
};

function setup() {
  const repository: WorkspaceMembershipRepositoryPort = {
    changeRole: vi.fn(async () => success("changed")),
    remove: vi.fn(async () => success("changed"))
  };
  const authorization: WorkspaceAuthorizationPort = {
    authorize: vi.fn(() => true),
    canInviteRole: vi.fn(({ context, role }) =>
      context.organizationMember && (
        context.organizationAdministrator ||
        (context.role === "admin" && role !== "admin")
      )
    ),
    canAssignRole: vi.fn(({ context, role }) =>
      context.organizationMember && (
        context.organizationAdministrator ||
        (context.role === "admin" && role !== "admin")
      )
    )
  };
  return {
    service: createWorkspaceMembershipService({ authorization, repository }),
    repository,
    authorization
  };
}

describe("Workspace membership service", () => {
  it("allows a Workspace Admin to change Editor and Viewer roles", async () => {
    const { service, repository } = setup();
    await expect(service.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context: workspaceAdmin,
      actorId: "workspace-admin-1",
      userId: "viewer-1",
      currentRole: "viewer",
      nextRole: "editor"
    })).resolves.toEqual(success(undefined));
    expect(repository.changeRole).toHaveBeenCalledWith({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "viewer-1",
      actorId: "workspace-admin-1",
      expectedRole: "viewer",
      nextRole: "editor",
      allowedRoles: ["editor", "viewer"]
    });
  });

  it("does not allow a Workspace Admin to promote or change a Workspace Admin", async () => {
    const { service, repository } = setup();
    await expect(service.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context: workspaceAdmin,
      actorId: "workspace-admin-1",
      userId: "member-1",
      currentRole: "editor",
      nextRole: "admin"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_MEMBERSHIP_FORBIDDEN" }
    });
    await expect(service.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context: workspaceAdmin,
      actorId: "workspace-admin-1",
      userId: "other-admin",
      currentRole: "admin",
      nextRole: "editor"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_MEMBERSHIP_FORBIDDEN" }
    });
    expect(repository.changeRole).not.toHaveBeenCalled();
  });

  it("allows Organization administration to assign Workspace Admin", async () => {
    const { service, repository } = setup();
    await expect(service.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context: organizationAdmin,
      actorId: "organization-admin-1",
      userId: "member-1",
      currentRole: "viewer",
      nextRole: "admin"
    })).resolves.toEqual(success(undefined));
    expect(repository.changeRole).toHaveBeenCalledWith(expect.objectContaining({
      expectedRole: "viewer",
      nextRole: "admin",
      allowedRoles: ["admin", "editor", "viewer"]
    }));
  });

  it("prevents removing the final Workspace Admin", async () => {
    const { service, repository } = setup();
    vi.mocked(repository.remove).mockResolvedValue(success("last-admin"));
    await expect(service.remove({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1", organizationId: "organization-1",
      context: organizationAdmin, actorId: "organization-admin-1",
      userId: "only-admin", targetRole: "admin"
    })).resolves.toMatchObject({
      ok: false, error: { code: "WORKSPACE_LAST_ADMIN_REQUIRED", retryable: false }
    });
  });

  it("allows a Workspace Admin to remove an Editor but not another Admin", async () => {
    const { service, repository } = setup();
    await expect(service.remove({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context: workspaceAdmin,
      actorId: "workspace-admin-1",
      userId: "editor-1",
      targetRole: "editor"
    })).resolves.toEqual(success(undefined));
    await expect(service.remove({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context: workspaceAdmin,
      actorId: "workspace-admin-1",
      userId: "admin-2",
      targetRole: "admin"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_MEMBERSHIP_FORBIDDEN" }
    });
    expect(repository.remove).toHaveBeenCalledTimes(1);
  });

  it("rejects stale membership role changes", async () => {
    const { service, repository } = setup();
    vi.mocked(repository.changeRole).mockResolvedValue(success("not-found-or-changed"));
    await expect(service.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      context: workspaceAdmin,
      actorId: "workspace-admin-1",
      userId: "viewer-1",
      currentRole: "viewer",
      nextRole: "editor"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_MEMBERSHIP_NOT_FOUND_OR_CHANGED", retryable: true }
    });
  });
});
