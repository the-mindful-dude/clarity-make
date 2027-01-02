import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { success } from "@repo/core/client";
import { createGitHubAppInstallationRouter } from "../src/routes/github-app-installation.route.js";

const organizationId = "00000000-0000-4000-8000-000000000001";
const installationId = "90001";
describe("GitHub App installation verification route", () => {
  let server: ReturnType<typeof createServer> | undefined;
  async function withServer(provider: { getInstallation: ReturnType<typeof vi.fn>; listRepositories?: ReturnType<typeof vi.fn>; getBranchHead?: ReturnType<typeof vi.fn> } | null,
    application: { registerVerifiedGitHubInstallation: ReturnType<typeof vi.fn>; connectProjectGitHubRepository?: ReturnType<typeof vi.fn>; getProjectGitHubBinding?: ReturnType<typeof vi.fn>; updateProjectGitHubRepositoryConfiguration?: ReturnType<typeof vi.fn> },
    run: (url: string) => Promise<void>) {
    const app = express();
    app.use(express.json());
    app.use("/api/v1/organizations", createGitHubAppInstallationRouter({ provider: provider as never, application: application as never }));
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected an ephemeral TCP listener.");
    await run("http://127.0.0.1:" + address.port + "/api/v1/organizations/" + organizationId + "/github/installation/verify");
  }
  afterEach(async () => {
    if (server?.listening) {
      const closed = once(server, "close");
      server.close();
      await closed;
    }
    server = undefined;
  });
  it("verifies installation metadata with GitHub before associating it to the authorized Organization", async () => {
    const provider = { getInstallation: vi.fn(async () => ({
      id: installationId, accountLogin: "acme", accountType: "Organization" as const,
      providerUpdatedAt: "2026-12-31T12:00:00Z"
    })) };
    const registerVerifiedGitHubInstallation = vi.fn(async () => success({
      organizationId, installationId, accountLogin: "acme", status: "active" as const,
      providerUpdatedAt: "2026-12-31T12:00:00.000000Z"
    }));
    await withServer(provider, { registerVerifiedGitHubInstallation }, async url => {
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ installationId })
      });
      expect(response.status).toBe(201);
      expect(provider.getInstallation).toHaveBeenCalledWith(installationId);
      expect(registerVerifiedGitHubInstallation).toHaveBeenCalledWith(expect.objectContaining({
        authentication: expect.objectContaining({ credentials: { accessToken: "user-token" } }),
        installation: expect.objectContaining({ organizationId, installationId, accountLogin: "acme", accountType: "Organization" })
      }));
    });
  });
  it("rechecks Organization authorization before listing installation-scoped repositories", async () => {
    const provider = {
      getInstallation: vi.fn(async () => ({
        id: installationId, accountLogin: "acme", accountType: "Organization" as const,
        providerUpdatedAt: "2026-12-31T12:00:00Z"
      })),
      listRepositories: vi.fn(async () => [{
        id: "70001", ownerLogin: "acme", name: "assembly", fullName: "Acme/assembly",
        htmlUrl: "https://github.com/Acme/assembly", defaultBranch: "main", private: true, archived: false
      }])
    };
    const registerVerifiedGitHubInstallation = vi.fn(async () => success({
      organizationId, installationId, accountLogin: "acme", status: "active" as const,
      providerUpdatedAt: "2026-12-31T12:00:00.000000Z"
    }));
    await withServer(provider, { registerVerifiedGitHubInstallation }, async verifyUrl => {
      const url = verifyUrl.replace("/github/installation/verify", "/github/installation/" + installationId + "/repositories");
      const response = await fetch(url, { headers: { authorization: "Bearer user-token" } });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ data: [{ id: "70001", fullName: "Acme/assembly", defaultBranch: "main" }] });
      expect(provider.getInstallation).toHaveBeenCalledWith(installationId);
      expect(registerVerifiedGitHubInstallation).toHaveBeenCalledTimes(1);
      expect(provider.listRepositories).toHaveBeenCalledWith(installationId);
    });
  });
  it("connects only an installed, non-archived repository after verifying the selected branch", async () => {
    const projectId = "00000000-0000-4000-8000-000000000002";
    const provider = {
      getInstallation: vi.fn(async () => ({ id: installationId, accountLogin: "acme", accountType: "Organization" as const, providerUpdatedAt: "2026-12-31T12:00:00Z" })),
      listRepositories: vi.fn(async () => [{ id: "70001", ownerLogin: "acme", name: "assembly", fullName: "Acme/assembly", htmlUrl: "https://github.com/Acme/assembly", defaultBranch: "main", private: true, archived: false }]),
      getBranchHead: vi.fn(async () => "a".repeat(40))
    };
    const registerVerifiedGitHubInstallation = vi.fn(async () => success({ organizationId, installationId, accountLogin: "acme", status: "active" as const, providerUpdatedAt: "2026-12-31T12:00:00.000000Z" }));
    const connectProjectGitHubRepository = vi.fn(async () => success({
      projectId, organizationId, installationId, repositoryId: "70001", repositoryFullName: "Acme/assembly",
      repositoryUrl: "https://github.com/Acme/assembly", defaultBranch: "main", branch: "main",
      assemblyPath: "assembly.json", lastSyncedCommitSha: "a".repeat(40), lastSyncedProjectRevision: null,
      syncingProjectRevision: null, syncBaseCommitSha: null, syncStatus: "idle" as const, syncRevision: 1,
      conflict: null, lastErrorCode: null, updatedAt: "2027-01-01T00:00:00.000Z"
    }));
    await withServer(provider, { registerVerifiedGitHubInstallation, connectProjectGitHubRepository }, async verifyUrl => {
      const url = verifyUrl.replace("/github/installation/verify", "/projects/" + projectId + "/github/connection");
      const response = await fetch(url, {
        method: "POST", headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ installationId, repositoryId: "70001", branch: "main", assemblyPath: "assembly.json" })
      });
      expect(response.status).toBe(201);
      expect(provider.listRepositories).toHaveBeenCalledWith(installationId);
      expect(provider.getBranchHead).toHaveBeenCalledWith(installationId, { ownerLogin: "acme", name: "assembly" }, "main");
      expect(connectProjectGitHubRepository).toHaveBeenCalledWith(expect.objectContaining({
        projectId, installationId, repositoryId: "70001", repositoryFullName: "Acme/assembly",
        branch: "main", assemblyPath: "assembly.json", remoteHeadSha: "a".repeat(40)
      }));
    });
  });


  it("reconfigures only the existing verified repository and fences its old checkpoint", async () => {
    const projectId = "00000000-0000-4000-8000-000000000002";
    const binding = {
      projectId, organizationId, installationId, repositoryId: "70001",
      repositoryFullName: "Acme/assembly", repositoryUrl: "https://github.com/Acme/assembly",
      defaultBranch: "main", branch: "main", assemblyPath: "assembly.json",
      lastSyncedCommitSha: "a".repeat(40), lastSyncedProjectRevision: 8,
      syncingProjectRevision: null, syncBaseCommitSha: null, syncStatus: "synced" as const,
      syncRevision: 4, conflict: null, lastErrorCode: null, updatedAt: "2027-01-01T00:00:00.000Z"
    };
    const provider = {
      getInstallation: vi.fn(async () => ({ id: installationId, accountLogin: "acme", accountType: "Organization" as const, providerUpdatedAt: "2027-01-01T00:00:00Z" })),
      listRepositories: vi.fn(async () => [{ id: "70001", ownerLogin: "acme", name: "assembly", fullName: "Acme/assembly", htmlUrl: "https://github.com/Acme/assembly", defaultBranch: "trunk", private: true, archived: false }]),
      getBranchHead: vi.fn(async () => "b".repeat(40))
    };
    const registerVerifiedGitHubInstallation = vi.fn(async () => success({ organizationId, installationId, accountLogin: "acme", status: "active" as const, providerUpdatedAt: "2027-01-01T00:00:00.000000Z" }));
    const getProjectGitHubBinding = vi.fn(async () => success(binding));
    const updateProjectGitHubRepositoryConfiguration = vi.fn(async () => success({
      ...binding, defaultBranch: "trunk", branch: "release/next", assemblyPath: "config/assembly.json",
      lastSyncedCommitSha: null, lastSyncedProjectRevision: null, syncStatus: "idle" as const, syncRevision: 5
    }));
    await withServer(provider, { registerVerifiedGitHubInstallation, getProjectGitHubBinding, updateProjectGitHubRepositoryConfiguration }, async verifyUrl => {
      const response = await fetch(verifyUrl.replace("/github/installation/verify", "/projects/" + projectId + "/github/connection/configuration"), {
        method: "PATCH", headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ expectedSyncRevision: 4, branch: "release/next", assemblyPath: "config/assembly.json" })
      });
      expect(response.status).toBe(200);
      expect(provider.getBranchHead).toHaveBeenCalledWith(installationId, { ownerLogin: "acme", name: "assembly" }, "release/next");
      expect(updateProjectGitHubRepositoryConfiguration).toHaveBeenCalledWith(expect.objectContaining({
        projectId, expectedSyncRevision: 4, branch: "release/next", assemblyPath: "config/assembly.json", defaultBranch: "trunk", remoteHeadSha: "b".repeat(40)
      }));
    });
  });

  it("rejects malformed Git refs before installation or branch API calls", async () => {
    const projectId = "00000000-0000-4000-8000-000000000002";
    const provider = { getInstallation: vi.fn(), listRepositories: vi.fn(), getBranchHead: vi.fn() };
    const registerVerifiedGitHubInstallation = vi.fn();
    const connectProjectGitHubRepository = vi.fn();
    await withServer(provider, { registerVerifiedGitHubInstallation, connectProjectGitHubRepository }, async verifyUrl => {
      for (const branch of ["feature..unsafe", "feature/", "feature/@{upstream}", "@", String.fromCharCode(31) + "branch"]) {
        const response = await fetch(verifyUrl.replace("/github/installation/verify", "/projects/" + projectId + "/github/connection"), {
          method: "POST", headers: { authorization: "Bearer user-token", "content-type": "application/json" },
          body: JSON.stringify({ installationId, repositoryId: "70001", branch, assemblyPath: "assembly.json" })
        });
        expect(response.status, branch).toBe(400);
      }
      expect(provider.getInstallation).not.toHaveBeenCalled();
      expect(provider.listRepositories).not.toHaveBeenCalled();
      expect(provider.getBranchHead).not.toHaveBeenCalled();
      expect(registerVerifiedGitHubInstallation).not.toHaveBeenCalled();
      expect(connectProjectGitHubRepository).not.toHaveBeenCalled();
    });
  });

  it("rejects a repository not included in the installation before persistence", async () => {
    const projectId = "00000000-0000-4000-8000-000000000002";
    const provider = {
      getInstallation: vi.fn(async () => ({ id: installationId, accountLogin: "acme", accountType: "Organization" as const, providerUpdatedAt: "2026-12-31T12:00:00Z" })),
      listRepositories: vi.fn(async () => []),
      getBranchHead: vi.fn()
    };
    const registerVerifiedGitHubInstallation = vi.fn(async () => success({ organizationId, installationId, accountLogin: "acme", status: "active" as const, providerUpdatedAt: "2026-12-31T12:00:00.000000Z" }));
    const connectProjectGitHubRepository = vi.fn();
    await withServer(provider, { registerVerifiedGitHubInstallation, connectProjectGitHubRepository }, async verifyUrl => {
      const response = await fetch(verifyUrl.replace("/github/installation/verify", "/projects/" + projectId + "/github/connection"), {
        method: "POST", headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ installationId, repositoryId: "70001", branch: "main", assemblyPath: "assembly.json" })
      });
      expect(response.status).toBe(422);
      expect(provider.getBranchHead).not.toHaveBeenCalled();
      expect(connectProjectGitHubRepository).not.toHaveBeenCalled();
    });
  });
  it("requires authentication and does not call GitHub for malformed input", async () => {
    const provider = { getInstallation: vi.fn() };
    const registerVerifiedGitHubInstallation = vi.fn();
    await withServer(provider, { registerVerifiedGitHubInstallation }, async url => {
      const response = await fetch(url, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ installationId: "bad" })
      });
      expect(response.status).toBe(401);
      expect(provider.getInstallation).not.toHaveBeenCalled();
      expect(registerVerifiedGitHubInstallation).not.toHaveBeenCalled();
    });
  });
  it("fails closed when the provider is not configured", async () => {
    const registerVerifiedGitHubInstallation = vi.fn();
    await withServer(null, { registerVerifiedGitHubInstallation }, async url => {
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ installationId })
      });
      expect(response.status).toBe(503);
      expect(registerVerifiedGitHubInstallation).not.toHaveBeenCalled();
    });
  });
});
