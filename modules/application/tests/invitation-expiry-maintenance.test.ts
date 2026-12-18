import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { OrganizationInvitationRepositoryPort } from "@repo/organization/client";
import type { WorkspaceInvitationRepositoryPort } from "@repo/workspace/client";
import { createInvitationExpiryMaintenance } from "../src/maintenance.js";

function createRepositories() {
  const organization = {
    expirePending: vi.fn(async () => success(3))
  } satisfies Pick<OrganizationInvitationRepositoryPort, "expirePending">;
  const workspace = {
    expirePending: vi.fn(async () => success(2))
  } satisfies Pick<WorkspaceInvitationRepositoryPort, "expirePending">;
  return { organization, workspace };
}

describe("invitation expiry maintenance", () => {
  it("expires both domains with the requested bounded batch and reports per-domain totals", async () => {
    const repositories = createRepositories();
    const maintenance = createInvitationExpiryMaintenance(repositories);

    await expect(maintenance.run({ limit: 75 })).resolves.toEqual(success({
      organizationExpired: 3,
      workspaceExpired: 2,
      totalExpired: 5
    }));
    expect(repositories.organization.expirePending).toHaveBeenCalledTimes(1);
    expect(repositories.organization.expirePending).toHaveBeenCalledWith({ limit: 75 });
    expect(repositories.workspace.expirePending).toHaveBeenCalledTimes(1);
    expect(repositories.workspace.expirePending).toHaveBeenCalledWith({ limit: 75 });
    expect(repositories.organization.expirePending.mock.invocationCallOrder[0])
      .toBeLessThan(repositories.workspace.expirePending.mock.invocationCallOrder[0] ?? 0);
  });

  it("uses a conservative default batch size", async () => {
    const repositories = createRepositories();
    await createInvitationExpiryMaintenance(repositories).run();
    expect(repositories.organization.expirePending).toHaveBeenCalledWith({ limit: 100 });
    expect(repositories.workspace.expirePending).toHaveBeenCalledWith({ limit: 100 });
  });

  it.each([0, -1, 501, 1.5, Number.NaN])("rejects invalid batch size %s without touching repositories", async limit => {
    const repositories = createRepositories();
    await expect(createInvitationExpiryMaintenance(repositories).run({ limit }))
      .resolves.toMatchObject({
        ok: false,
        error: { code: "INVALID_INVITATION_EXPIRY_BATCH", retryable: false }
      });
    expect(repositories.organization.expirePending).not.toHaveBeenCalled();
    expect(repositories.workspace.expirePending).not.toHaveBeenCalled();
  });

  it("does not start Workspace expiry when Organization expiry fails", async () => {
    const repositories = createRepositories();
    repositories.organization.expirePending.mockResolvedValue(failure({
      code: "ORGANIZATION_EXPIRY_UNAVAILABLE",
      message: "Database unavailable",
      retryable: true
    }));

    await expect(createInvitationExpiryMaintenance(repositories).run()).resolves.toEqual(failure({
      code: "ORGANIZATION_EXPIRY_UNAVAILABLE",
      message: "Database unavailable",
      retryable: true
    }));
    expect(repositories.workspace.expirePending).not.toHaveBeenCalled();
  });

  it("returns Workspace failure after Organization's independently committed batch", async () => {
    const repositories = createRepositories();
    repositories.workspace.expirePending.mockResolvedValue(failure({
      code: "WORKSPACE_EXPIRY_UNAVAILABLE",
      message: "Database unavailable",
      retryable: true
    }));

    await expect(createInvitationExpiryMaintenance(repositories).run()).resolves.toEqual(failure({
      code: "WORKSPACE_EXPIRY_UNAVAILABLE",
      message: "Database unavailable",
      retryable: true
    }));
    expect(repositories.organization.expirePending).toHaveBeenCalledOnce();
    expect(repositories.workspace.expirePending).toHaveBeenCalledOnce();
  });

  it("sanitizes unexpected repository exceptions into a retryable maintenance error", async () => {
    const repositories = createRepositories();
    repositories.organization.expirePending.mockRejectedValue(new Error("sensitive database details"));

    await expect(createInvitationExpiryMaintenance(repositories).run()).resolves.toMatchObject({
      ok: false,
      error: {
        code: "INVITATION_EXPIRY_MAINTENANCE_FAILED",
        message: "Invitation expiry maintenance could not be completed.",
        retryable: true
      }
    });
  });
});
