import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { success } from "@repo/core/client";
import { createGitHubAppInstallationRouter } from "../src/routes/github-app-installation.route.js";
vi.mock("../src/application/workflow-version-artifact.service.js", () => ({
  compileAndPersistWorkflowVersion: vi.fn(async () => ({ ok: true, value: { format: "application/vnd.clarity.assembly+json", digest: "sha256:test", content: { version: 1 } } }))
}));

const organizationId = "00000000-0000-4000-8000-000000000001";
const installationId = "90001";
describe("GitHub App installation verification route", () => {
  let server: ReturnType<typeof createServer> | undefined;
  async function withServer(provider: { getInstallation?: ReturnType<typeof vi.fn>; listRepositories?: ReturnType<typeof vi.fn>; getBranchHead?: ReturnType<typeof vi.fn>; compareCommits?: ReturnType<typeof vi.fn>; commitFiles?: ReturnType<typeof vi.fn> } | null,
    application: { registerVerifiedGitHubInstallation?: ReturnType<typeof vi.fn>; connectProjectGitHubRepository?: ReturnType<typeof vi.fn>; getProjectGitHubBinding?: ReturnType<typeof vi.fn>; updateProjectGitHubRepositoryConfiguration?: ReturnType<typeof vi.fn>; getAuthenticatedActor?: ReturnType<typeof vi.fn>; getProject?: ReturnType<typeof vi.fn>; beginProjectGitHubSync?: ReturnType<typeof vi.fn>; completeProjectGitHubSync?: ReturnType<typeof vi.fn>; recordProjectGitHubConflict?: ReturnType<typeof vi.fn>; recordProjectGitHubFailure?: ReturnType<typeof vi.fn> },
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


  it("publishes an authorized persisted workflow version and advances the durable GitHub checkpoint", async () => {
    const projectId = "00000000-0000-4000-8000-000000000002";
    const baseSha = "a".repeat(40);
    const commitSha = "b".repeat(40);
    const binding = {
      projectId, organizationId, installationId, repositoryId: "70001",
      repositoryFullName: "Acme/assembly", repositoryUrl: "https://github.com/Acme/assembly",
      defaultBranch: "main", branch: "main", assemblyPath: "assembly.json",
      lastSyncedCommitSha: baseSha, lastSyncedProjectRevision: 7,
      syncingProjectRevision: null, syncBaseCommitSha: null, syncStatus: "synced" as const,
      syncRevision: 8, conflict: null, lastErrorCode: null, updatedAt: "2027-01-01T00:00:00.000Z"
    };
    const syncing = { ...binding, syncStatus: "syncing" as const, syncRevision: 9, syncingProjectRevision: 8, syncBaseCommitSha: baseSha };
    const completed = { ...binding, syncStatus: "synced" as const, syncRevision: 10, lastSyncedCommitSha: commitSha, lastSyncedProjectRevision: 8 };
    const provider = {
      getBranchHead: vi.fn(async () => baseSha),
      compareCommits: vi.fn(),
      commitFiles: vi.fn(async () => ({ sha: commitSha, treeSha: "c".repeat(40), parentShas: [baseSha], htmlUrl: "https://github.com/Acme/assembly/commit/" + commitSha }))
    };
    const application = {
      getAuthenticatedActor: vi.fn(async () => success({ actorId: "00000000-0000-4000-8000-000000000003" })),
      getProjectGitHubBinding: vi.fn(async () => success(binding)),
      getProject: vi.fn(async () => success({ id: projectId, name: "Workflow", workspaceId: "00000000-0000-4000-8000-000000000004", updatedAt: "2027-01-01T00:00:00.123456Z", description: null, status: "active", createdAt: "2026-01-01T00:00:00.000Z" })),
      beginProjectGitHubSync: vi.fn(async () => success(syncing)),
      completeProjectGitHubSync: vi.fn(async () => success(completed)),
      recordProjectGitHubFailure: vi.fn(),
      recordProjectGitHubConflict: vi.fn()
    };
    await withServer(provider, application, async verifyUrl => {
      const response = await fetch(verifyUrl.replace("/github/installation/verify", "/projects/" + projectId + "/github/sync"), {
        method: "POST", headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ expectedSyncRevision: 8, workflowVersion: 8 })
      });
      expect(response.status).toBe(200);
      expect(provider.getBranchHead).toHaveBeenCalledWith(installationId, { ownerLogin: "Acme", name: "assembly" }, "main");
      expect(provider.commitFiles).toHaveBeenCalledWith(installationId, { ownerLogin: "Acme", name: "assembly" }, expect.objectContaining({
        branch: "main", expectedHeadSha: baseSha, files: [{ path: "assembly.json", content: "{\"version\":1}" }]
      }));
      expect(application.beginProjectGitHubSync).toHaveBeenCalledWith(expect.objectContaining({
        projectId, expectedSyncRevision: 8, projectRevision: Date.parse("2027-01-01T00:00:00.123456Z") * 1000 + 456, expectedHeadSha: baseSha
      }));
      expect(application.completeProjectGitHubSync).toHaveBeenCalledWith(expect.objectContaining({
        projectId, expectedSyncRevision: 9, projectRevision: Date.parse("2027-01-01T00:00:00.123456Z") * 1000 + 456, commitSha
      }));
      expect(application.recordProjectGitHubFailure).not.toHaveBeenCalled();
    });
  });

  it("releases the sync lease and exposes the accepted commit when checkpoint persistence fails", async () => {
    const projectId = "00000000-0000-4000-8000-000000000002";
    const baseSha = "a".repeat(40);
    const commitSha = "b".repeat(40);
    const binding = {
      projectId, organizationId, installationId, repositoryId: "70001",
      repositoryFullName: "Acme/assembly", repositoryUrl: "https://github.com/Acme/assembly",
      defaultBranch: "main", branch: "main", assemblyPath: "assembly.json",
      lastSyncedCommitSha: baseSha, lastSyncedProjectRevision: 7,
      syncingProjectRevision: null, syncBaseCommitSha: null, syncStatus: "synced" as const,
      syncRevision: 8, conflict: null, lastErrorCode: null, updatedAt: "2027-01-01T00:00:00.000Z"
    };
    const syncing = { ...binding, syncStatus: "syncing" as const, syncRevision: 9, syncingProjectRevision: 8, syncBaseCommitSha: baseSha };
    const provider = {
      getBranchHead: vi.fn(async () => baseSha),
      compareCommits: vi.fn(),
      commitFiles: vi.fn(async () => ({ sha: commitSha, treeSha: "c".repeat(40), parentShas: [baseSha], htmlUrl: "https://github.com/Acme/assembly/commit/" + commitSha }))
    };
    const application = {
      getAuthenticatedActor: vi.fn(async () => success({ actorId: "00000000-0000-4000-8000-000000000003" })),
      getProjectGitHubBinding: vi.fn(async () => success(binding)),
      getProject: vi.fn(async () => success({ id: projectId, name: "Workflow", workspaceId: "00000000-0000-4000-8000-000000000004", updatedAt: "2027-01-01T00:00:00.123456Z", description: null, status: "active", createdAt: "2026-01-01T00:00:00.000Z" })),
      beginProjectGitHubSync: vi.fn(async () => success(syncing)),
      completeProjectGitHubSync: vi.fn(async () => ({ ok: false, error: { code: "PROJECT_GITHUB_STATE_CONFLICT", message: "Project changed during publication.", retryable: true } })),
      recordProjectGitHubFailure: vi.fn(async () => success({ ...syncing, syncStatus: "failed" as const, syncRevision: 10, syncingProjectRevision: null, syncBaseCommitSha: null, lastErrorCode: "GITHUB_SYNC_CHECKPOINT_FAILED" }))
    };
    await withServer(provider, application, async verifyUrl => {
      const response = await fetch(verifyUrl.replace("/github/installation/verify", "/projects/" + projectId + "/github/sync"), {
        method: "POST", headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ expectedSyncRevision: 8, workflowVersion: 8 })
      });
      const payload = await response.json() as { error: { code: string }; commit: { sha: string; url: string }; recovery: { leaseReleased: boolean } };
      expect(response.status).toBe(503);
      expect(payload.error.code).toBe("GITHUB_SYNC_CHECKPOINT_FAILED");
      expect(payload.commit).toEqual({ sha: commitSha, url: "https://github.com/Acme/assembly/commit/" + commitSha });
      expect(payload.recovery.leaseReleased).toBe(true);
      expect(application.recordProjectGitHubFailure).toHaveBeenCalledWith(expect.objectContaining({
        projectId, expectedSyncRevision: syncing.syncRevision, errorCode: "GITHUB_SYNC_CHECKPOINT_FAILED"
      }));
      expect(application.completeProjectGitHubSync).toHaveBeenCalledTimes(1);
    });
  });

  it("records a remote-advance conflict without writing to the branch", async () => {
    const projectId = "00000000-0000-4000-8000-000000000002";
    const baseSha = "a".repeat(40);
    const remoteSha = "d".repeat(40);
    const binding = {
      projectId, organizationId, installationId, repositoryId: "70001",
      repositoryFullName: "Acme/assembly", repositoryUrl: "https://github.com/Acme/assembly",
      defaultBranch: "main", branch: "main", assemblyPath: "assembly.json",
      lastSyncedCommitSha: baseSha, lastSyncedProjectRevision: 7,
      syncingProjectRevision: null, syncBaseCommitSha: null, syncStatus: "synced" as const,
      syncRevision: 8, conflict: null, lastErrorCode: null, updatedAt: "2027-01-01T00:00:00.000Z"
    };
    const syncing = { ...binding, syncStatus: "syncing" as const, syncRevision: 9, syncingProjectRevision: 8, syncBaseCommitSha: baseSha };
    const conflict = { ...syncing, syncStatus: "conflict" as const, syncRevision: 10, syncingProjectRevision: null, syncBaseCommitSha: null };
    const provider = {
      getBranchHead: vi.fn(async () => remoteSha),
      compareCommits: vi.fn(async () => ({ aheadBy: 1, behindBy: 0, mergeBaseSha: baseSha, filesChanged: 1 })),
      commitFiles: vi.fn()
    };
    const application = {
      getAuthenticatedActor: vi.fn(async () => success({ actorId: "00000000-0000-4000-8000-000000000003" })),
      getProjectGitHubBinding: vi.fn(async () => success(binding)),
      getProject: vi.fn(async () => success({ id: projectId, name: "Workflow", workspaceId: "00000000-0000-4000-8000-000000000004", updatedAt: "2027-01-01T00:00:00.123456Z", description: null, status: "active", createdAt: "2026-01-01T00:00:00.000Z" })),
      beginProjectGitHubSync: vi.fn(async () => success(syncing)),
      recordProjectGitHubConflict: vi.fn(async () => success(conflict)),
      recordProjectGitHubFailure: vi.fn()
    };
    await withServer(provider, application, async verifyUrl => {
      const response = await fetch(verifyUrl.replace("/github/installation/verify", "/projects/" + projectId + "/github/sync"), {
        method: "POST", headers: { authorization: "Bearer user-token", "content-type": "application/json" },
        body: JSON.stringify({ expectedSyncRevision: 8, workflowVersion: 8 })
      });
      expect(response.status).toBe(409);
      expect(provider.commitFiles).not.toHaveBeenCalled();
      expect(application.recordProjectGitHubConflict).toHaveBeenCalledWith(expect.objectContaining({
        projectId, expectedSyncRevision: 9,
        conflict: expect.objectContaining({ baseCommitSha: baseSha, remoteCommitSha: remoteSha, reason: "remote_advanced" })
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
