import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiApplication } from "@repo/application/api";
import { createOrganizationRouter } from "../src/routes/organization.route";

async function withOrganizationApi(
  application: ApiApplication,
  exercise: (baseUrl: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/organizations", createOrganizationRouter(application));
  const server = app.listen(0);
  await once(server, "listening");
  try {
    const port = (server.address() as AddressInfo).port;
    await exercise(`http://127.0.0.1:${port}/api/v1/organizations`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

describe("Organization HTTP transport", () => {
  afterEach(() => vi.restoreAllMocks());

  it("rejects requests without bearer credentials before invoking the application", async () => {
    const listOrganizations = vi.fn();
    const application = { listOrganizations } as unknown as ApiApplication;

    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(baseUrl);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({
        error: { code: "AUTH_CREDENTIALS_MISSING" }
      });
    });

    expect(listOrganizations).not.toHaveBeenCalled();
  });

  it("forwards bearer credentials to the application without accepting a caller-supplied actor", async () => {
    const listOrganizations = vi.fn(async () => ({
      ok: true as const,
      value: [{ id: "org-1", name: "Example", isPersonal: false, role: "owner" as const }]
    }));
    const application = { listOrganizations } as unknown as ApiApplication;

    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(baseUrl, {
        headers: { authorization: "Bearer verified-access-token" }
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        data: [{ id: "org-1", name: "Example", isPersonal: false, role: "owner" }]
      });
    });

    expect(listOrganizations).toHaveBeenCalledWith(expect.objectContaining({
      credentials: { accessToken: "verified-access-token" },
      context: { correlationId: expect.any(String) }
    }));
  });

  it("rejects extra identity fields in invitation payloads before invoking the domain facade", async () => {
    const createOrganizationInvitation = vi.fn();
    const application = { createOrganizationInvitation } as unknown as ApiApplication;

    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/org-1/invitations`, {
        method: "POST",
        headers: {
          authorization: "Bearer verified-access-token",
          "content-type": "application/json"
        },
        body: JSON.stringify({
          email: "member@example.com",
          role: "member",
          actorId: "attacker-controlled-id"
        })
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "INVALID_ORGANIZATION_INVITATION" }
      });
    });

    expect(createOrganizationInvitation).not.toHaveBeenCalled();
  });

  it("delegates membership role changes and returns the application result", async () => {
    const changeOrganizationMemberRole = vi.fn(async () => ({
      ok: true as const,
      value: undefined
    }));
    const application = { changeOrganizationMemberRole } as unknown as ApiApplication;

    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/org-1/members/user-1/role`, {
        method: "POST",
        headers: {
          authorization: "Bearer verified-access-token",
          "content-type": "application/json"
        },
        body: JSON.stringify({ currentRole: "member", nextRole: "admin" })
      });
      expect(response.status).toBe(200);
    });

    expect(changeOrganizationMemberRole).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "org-1",
      userId: "user-1",
      currentRole: "member",
      nextRole: "admin"
    }));
  });
});
