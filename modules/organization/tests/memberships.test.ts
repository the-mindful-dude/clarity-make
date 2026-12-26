import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type {
  OrganizationAuthorizationPort,
  OrganizationMembershipRepositoryPort
} from "../src/contracts.js";
import { createOrganizationMembershipService } from "../src/memberships.js";

const owner = {
  organizationId: "organization-1",
  actorId: "owner-1",
  role: "owner" as const
};

function setup() {
  const repository: OrganizationMembershipRepositoryPort = {
    changeRole: vi.fn(async () => success(true)),
    remove: vi.fn(async () => success(true)),
    transferOwnership: vi.fn(async () => success(true))
  };
  const authorization: OrganizationAuthorizationPort = {
    authorize: vi.fn(({ context, action }) =>
      context.role === "owner" || (context.role === "admin" && action !== "transfer-ownership" && action !== "delete-organization")
    ),
    canInviteRole: vi.fn(({ context, role }) => context.role === "owner" || (context.role === "admin" && role === "member")),
    canChangeMemberRole: vi.fn(({ context, currentRole, nextRole }) =>
      context.role === "owner" && currentRole !== "owner" && nextRole !== "owner" && currentRole !== nextRole
    ),
    canRemoveMember: vi.fn(({ context, targetRole }) =>
      targetRole !== "owner" && (context.role === "owner" || (context.role === "admin" && targetRole === "member"))
    ),
    canTransferOwnership: vi.fn(context => context.role === "owner")
  };
  return {
    service: createOrganizationMembershipService({ authorization, repository }),
    repository,
    authorization
  };
}

describe("Organization membership service", () => {
  it("changes a member role only when the policy authorizes the expected transition", async () => {
    const { service, repository } = setup();
    await expect(service.changeRole({
      context: owner,
      correlationId: "membership-request",
      userId: "member-1",
      currentRole: "member",
      nextRole: "admin"
    })).resolves.toEqual(success(undefined));
    expect(repository.changeRole).toHaveBeenCalledWith({
      organizationId: "organization-1",
      userId: "member-1",
      actorId: "owner-1",
      correlationId: "membership-request",
      expectedRole: "member",
      nextRole: "admin"
    });
  });

  it("does not allow an Organization Admin to grant or change the Admin role", async () => {
    const { service, repository } = setup();
    await expect(service.changeRole({
      context: { ...owner, actorId: "admin-1", role: "admin" },
      userId: "member-1",
      currentRole: "member",
      nextRole: "admin"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBERSHIP_FORBIDDEN" }
    });
    expect(repository.changeRole).not.toHaveBeenCalled();
  });

  it("prevents removal of the Organization Owner", async () => {
    const { service, repository } = setup();
    await expect(service.remove({
      context: owner,
      correlationId: "membership-request",
      userId: "owner-1",
      targetRole: "owner"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBERSHIP_FORBIDDEN" }
    });
    expect(repository.remove).not.toHaveBeenCalled();
  });

  it("allows an Organization Admin to remove a Member but not another Admin", async () => {
    const { service, repository } = setup();
    const adminContext = { ...owner, actorId: "admin-1", role: "admin" as const };
    await expect(service.remove({
      context: adminContext,
      correlationId: "membership-request",
      userId: "member-1",
      targetRole: "member"
    })).resolves.toEqual(success(undefined));
    await expect(service.remove({
      context: adminContext,
      correlationId: "membership-request",
      userId: "admin-2",
      targetRole: "admin"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBERSHIP_FORBIDDEN" }
    });
    expect(repository.remove).toHaveBeenCalledTimes(1);
  });

  it("requires the current Owner and a different target for ownership transfer", async () => {
    const { service, repository } = setup();
    await expect(service.transferOwnership({
      context: owner,
      correlationId: "membership-request",
      nextOwnerId: "owner-1"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBERSHIP_INVALID_TARGET" }
    });
    await expect(service.transferOwnership({
      context: { ...owner, actorId: "admin-1", role: "admin" },
      nextOwnerId: "member-1"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBERSHIP_FORBIDDEN" }
    });
    expect(repository.transferOwnership).not.toHaveBeenCalled();
  });

  it("rejects membership mutations without a trusted actor identity", async () => {
    const { service, repository } = setup();
    const missingActor = { ...owner, actorId: " " };
    await expect(service.changeRole({
      context: missingActor,
      correlationId: "membership-request",
      userId: "member-1",
      currentRole: "member",
      nextRole: "admin"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBERSHIP_FORBIDDEN" }
    });
    await expect(service.remove({
      context: missingActor,
      correlationId: "membership-request",
      userId: "member-1",
      targetRole: "member"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBERSHIP_FORBIDDEN" }
    });
    expect(repository.changeRole).not.toHaveBeenCalled();
    expect(repository.remove).not.toHaveBeenCalled();
  });

  it("surfaces a stale membership role as a retryable conflict", async () => {
    const { service, repository } = setup();
    vi.mocked(repository.changeRole).mockResolvedValue(success(false));
    await expect(service.changeRole({
      context: owner,
      correlationId: "membership-request",
      userId: "member-1",
      currentRole: "member",
      nextRole: "admin"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBERSHIP_NOT_FOUND_OR_CHANGED", retryable: true }
    });
  });
});
