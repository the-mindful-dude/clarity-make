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
  it("creates Organizations through a strict authenticated request", async () => {
    const createOrganization = vi.fn(async () => ({ ok: true as const, value: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Acme", isPersonal: false, role: "owner" as const, updatedAt: "2026-12-21T12:00:00.000Z" } }));
    const application = { createOrganization } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(baseUrl, { method: "POST", headers: { authorization: "Bearer verified", "content-type": "application/json" }, body: JSON.stringify({ name: " Acme " }) });
      expect(response.status).toBe(201); expect(await response.json()).toMatchObject({ data: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "owner" } });
    });
    expect(createOrganization).toHaveBeenCalledWith(expect.objectContaining({ name: "Acme" }));
  });

  it("serves bounded Organization discovery pages", async () => {
    const listOrganizationsPage = vi.fn(async () => ({ ok: true as const, value: { organizations: [], nextCursor: null } }));
    const application = { listOrganizationsPage } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(baseUrl + "/page?limit=1&search=Acme", { headers: { authorization: "Bearer verified-access-token" } });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: { organizations: [], nextCursor: null } });
    });
    expect(listOrganizationsPage).toHaveBeenCalledWith(expect.objectContaining({ limit: 1, search: "Acme" }));
  });

  it("rejects invalid Organization discovery search terms", async () => {
    const listOrganizationsPage = vi.fn();
    const application = { listOrganizationsPage } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(baseUrl + "/page?search=%20%20", { headers: { authorization: "Bearer verified-access-token" } });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "INVALID_ORGANIZATION_LIST_PAGE" } });
    });
    expect(listOrganizationsPage).not.toHaveBeenCalled();
  });

  it("rejects invalid Organization discovery pagination", async () => {
    const listOrganizationsPage = vi.fn();
    const application = { listOrganizationsPage } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(baseUrl + "/page?limit=101", { headers: { authorization: "Bearer verified-access-token" } });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "INVALID_ORGANIZATION_LIST_PAGE" } });
    });
    expect(listOrganizationsPage).not.toHaveBeenCalled();
  });

  it("delegates authenticated Organization deletion", async () => {
    const deleteOrganization = vi.fn(async () => ({ ok: true as const, value: undefined }));
    const application = { deleteOrganization } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const denied = await fetch(baseUrl + "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { method: "DELETE" }); expect(denied.status).toBe(401);
      const response = await fetch(baseUrl + "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { method: "DELETE", headers: { authorization: "Bearer verified" } }); expect(response.status).toBe(200);
    });
    expect(deleteOrganization).toHaveBeenCalledTimes(1);
    expect(deleteOrganization).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }));
  });


  it("rejects malformed ownership targets before invoking the application", async () => {
    const transferOrganizationOwnership = vi.fn();
    const application = { transferOrganizationOwnership } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/ownership`, {
        method: "POST",
        headers: { authorization: "Bearer verified-access-token", "content-type": "application/json" },
        body: JSON.stringify({ nextOwnerId: "not-a-uuid" })
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "INVALID_OWNERSHIP_TRANSFER" } });
    });
    expect(transferOrganizationOwnership).not.toHaveBeenCalled();
  });

  afterEach(() => vi.restoreAllMocks());

  it("forwards independent keyset cursors to the application", async () => {
    const getOrganizationDirectory = vi.fn(async () => ({
      ok: true as const,
      value: { members: [], pendingInvitations: [], membersNextCursor: null, invitationsNextCursor: null }
    }));
    const application = { getOrganizationDirectory } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?limit=25&memberCursor=eyJjcmVhdGVkQXQiOiIyMDI2LTEyLTAxVDAwOjAwOjAwLjAwMFoiLCJpZCI6IjExMTExMTExLTExMTEtNDExMS04MTExLTExMTExMTExMTExMSJ9&invitationCursor=eyJjcmVhdGVkQXQiOiIyMDI2LTEyLTAxVDAwOjAwOjAwLjAwMFoiLCJpZCI6IjIyMjIyMjIyLTIyMjItNDIyMi04MjIyLTIyMjIyMjIyMjIyMiJ9`, {
        headers: { authorization: "Bearer verified-access-token" }
      });
      expect(response.status).toBe(200);
    });
    expect(getOrganizationDirectory).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", limit: 25, memberCursor: "eyJjcmVhdGVkQXQiOiIyMDI2LTEyLTAxVDAwOjAwOjAwLjAwMFoiLCJpZCI6IjExMTExMTExLTExMTEtNDExMS04MTExLTExMTExMTExMTExMSJ9", invitationCursor: "eyJjcmVhdGVkQXQiOiIyMDI2LTEyLTAxVDAwOjAwOjAwLjAwMFoiLCJpZCI6IjIyMjIyMjIyLTIyMjItNDIyMi04MjIyLTIyMjIyMjIyMjIyMiJ9"
    }));
  });

  it("forwards Organization directory search and role filters", async () => {
    const getOrganizationDirectory = vi.fn(async () => ({ ok: true as const, value: { members: [], pendingInvitations: [], membersNextCursor: null, invitationsNextCursor: null } }));
    const application = { getOrganizationDirectory } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?memberSearch=Alice&memberRole=member&invitationSearch=example.com&invitationRole=admin`, { headers: { authorization: "Bearer verified-access-token" } });
      expect(response.status).toBe(200);
    });
    expect(getOrganizationDirectory).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", memberSearch: "Alice", memberRole: "member", invitationSearch: "example.com", invitationRole: "admin"
    }));
  });

  it("accepts the full provider email length for administrator member search", async () => {
    const getOrganizationDirectory = vi.fn(async () => ({
      ok: true as const,
      value: { members: [], pendingInvitations: [], membersNextCursor: null, invitationsNextCursor: null }
    }));
    const application = { getOrganizationDirectory } as unknown as ApiApplication;
    const search = "a".repeat(308) + "@example.com";
    expect(search).toHaveLength(320);
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?memberSearch=${encodeURIComponent(search)}`, {
        headers: { authorization: "Bearer verified-access-token" }
      });
      expect(response.status).toBe(200);
    });
    expect(getOrganizationDirectory).toHaveBeenCalledWith(expect.objectContaining({ memberSearch: search }));
  });

  it("rejects invalid Organization directory filters before invoking the application", async () => {
    const getOrganizationDirectory = vi.fn();
    const application = { getOrganizationDirectory } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?memberSearch=%20%20%20&memberRole=superadmin`, { headers: { authorization: "Bearer verified-access-token" } });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" } });
    });
    expect(getOrganizationDirectory).not.toHaveBeenCalled();
  });

  it("rejects invalid directory pagination before invoking the application", async () => {
    const getOrganizationDirectory = vi.fn();
    const application = { getOrganizationDirectory } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?limit=1000`, {
        headers: { authorization: "Bearer verified-access-token" }
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "INVALID_ORGANIZATION_DIRECTORY_PAGE" }
      });
    });
    expect(getOrganizationDirectory).not.toHaveBeenCalled();
  });

  it("rejects malformed Organization and member identifiers before invoking the application", async () => {
    const getOrganizationDirectory = vi.fn();
    const changeOrganizationMemberRole = vi.fn();
    const application = { getOrganizationDirectory, changeOrganizationMemberRole } as unknown as ApiApplication;
    await withOrganizationApi(application, async baseUrl => {
      const invalidOrganization = await fetch(baseUrl + "/not-a-uuid", { headers: { authorization: "Bearer verified-access-token" } });
      expect(invalidOrganization.status).toBe(400);
      expect(await invalidOrganization.json()).toMatchObject({ error: { code: "INVALID_ORGANIZATION_ID" } });
      const invalidMember = await fetch(baseUrl + "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/members/not-a-uuid/role", {
        method: "POST",
        headers: { authorization: "Bearer verified-access-token", "content-type": "application/json" },
        body: JSON.stringify({ currentRole: "member", nextRole: "admin" })
      });
      expect(invalidMember.status).toBe(400);
      expect(await invalidMember.json()).toMatchObject({ error: { code: "INVALID_ORGANIZATION_MEMBER_ID" } });
    });
    expect(getOrganizationDirectory).not.toHaveBeenCalled();
    expect(changeOrganizationMemberRole).not.toHaveBeenCalled();
  });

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
      value: [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Example", isPersonal: false, role: "owner" as const }]
    }));
    const application = { listOrganizations } as unknown as ApiApplication;

    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(baseUrl, {
        headers: { authorization: "Bearer verified-access-token" }
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        data: [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Example", isPersonal: false, role: "owner" }]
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
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/invitations`, {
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

  it("validates and delegates Organization metadata updates with the expected version", async () => {
    const updateOrganizationMetadata = vi.fn(async () => ({
      ok: true as const,
      value: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Renamed", updatedAt: "2026-12-20T13:00:00.000Z" }
    }));
    const application = { updateOrganizationMetadata } as unknown as ApiApplication;

    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer verified-access-token",
          "content-type": "application/json"
        },
        body: JSON.stringify({
          name: "  Renamed  ",
          expectedUpdatedAt: "2026-12-20T12:00:00.000Z"
        })
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        data: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Renamed" }
      });
    });

    expect(updateOrganizationMetadata).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Renamed",
      expectedUpdatedAt: "2026-12-20T12:00:00.000Z"
    }));
  });

  it("rejects malformed Organization metadata and extra privilege fields", async () => {
    const updateOrganizationMetadata = vi.fn();
    const application = { updateOrganizationMetadata } as unknown as ApiApplication;

    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer verified-access-token",
          "content-type": "application/json"
        },
        body: JSON.stringify({
          name: "Renamed",
          expectedUpdatedAt: "not-a-timestamp",
          actorId: "attacker-controlled",
          role: "owner"
        })
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "INVALID_ORGANIZATION_METADATA" }
      });
    });

    expect(updateOrganizationMetadata).not.toHaveBeenCalled();
  });

  it("delegates membership role changes and returns the application result", async () => {
    const changeOrganizationMemberRole = vi.fn(async () => ({
      ok: true as const,
      value: undefined
    }));
    const application = { changeOrganizationMemberRole } as unknown as ApiApplication;

    await withOrganizationApi(application, async baseUrl => {
      const response = await fetch(`${baseUrl}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/members/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/role`, {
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
      organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      userId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      currentRole: "member",
      nextRole: "admin"
    }));
  });
});
