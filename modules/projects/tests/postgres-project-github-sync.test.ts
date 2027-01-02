import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresProjectGitHubSyncAdapter } from "../src/postgres-project-github-sync.js";

const actorId = "00000000-0000-4000-8000-000000000001";
const projectId = "00000000-0000-4000-8000-000000000002";
const sha = "a".repeat(40);

function row(overrides: Record<string, unknown> = {}) {
  return {
    project_id: projectId,
    organization_id: "00000000-0000-4000-8000-000000000003",
    installation_id: "90001",
    repository_id: "90002",
    repository_full_name: "acme/project",
    repository_url: "https://github.com/acme/project",
    default_branch: "main",
    branch: "main",
    assembly_path: "assembly.json",
    last_synced_commit_sha: null,
    last_synced_project_revision: null,
    syncing_project_revision: null,
    sync_base_commit_sha: null,
    sync_status: "idle",
    sync_revision: 1,
    conflict: null,
    last_error_code: null,
    updated_at: "2026-12-31T12:00:00.000000Z",
    ...overrides
  };
}

function persistenceWithResponses(responses: readonly Record<string, unknown>[][]) {
  const queue = [...responses];
  const query = vi.fn(async (_statement: { readonly text: string; readonly values: readonly unknown[] }) => success(queue.shift() ?? []));
  return { persistence: { query } as unknown as PersistencePort, query };
}

describe("PostgreSQL Project GitHub synchronization adapter", () => {
  it("makes repository connect idempotent only for an authorized Workspace administrator", async () => {
    const { persistence, query } = persistenceWithResponses([
      [],
      [{ allowed: true }],
      [row()]
    ]);
    const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
    const result = await adapter.connect(actorId, {
      projectId,
      installationId: "90001",
      repositoryId: "90002",
      repositoryFullName: "acme/project",
      repositoryUrl: "https://github.com/acme/project",
      defaultBranch: "main",
      branch: "main",
      assemblyPath: "assembly.json",
      remoteHeadSha: "a".repeat(40)
    });
    expect(result.ok).toBe(true);
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[0]?.[0].text).toContain("ON CONFLICT DO NOTHING");
    expect(query.mock.calls[0]?.[0].text).toContain('"last_synced_commit_sha")');
    expect(query.mock.calls[0]?.[0].values?.[9]).toBe("a".repeat(40));
    expect(query.mock.calls[0]?.[0].text).toContain("installation.\"status\" = 'active'");
    expect(query.mock.calls[1]?.[0].text).toContain("workspace_memberships");
  });

  it("does not disclose or reuse an existing binding when the caller lacks admin authority", async () => {
    const { persistence, query } = persistenceWithResponses([[], [{ allowed: false }]]);
    const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
    const result = await adapter.connect(actorId, {
      projectId,
      installationId: "90001",
      repositoryId: "90002",
      repositoryFullName: "acme/project",
      repositoryUrl: "https://github.com/acme/project",
      defaultBranch: "main",
      branch: "main",
      assemblyPath: "assembly.json",
      remoteHeadSha: "a".repeat(40)
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PROJECT_GITHUB_FORBIDDEN");
    expect(query).toHaveBeenCalledTimes(2);
  });


  it("rejects invalid Git refs before issuing persistence queries", async () => {
    const invalidRefs = ["", "feature..unsafe", "feature/", "feature\\name", "feature\u0000name", ".hidden", "feature/.hidden", "feature.lock", "feature/@{upstream}", "feature name", "@", "\u001fbranch"];
    for (const branch of invalidRefs) {
      const { persistence, query } = persistenceWithResponses([]);
      const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
      const result = await adapter.connect(actorId, {
        projectId,
        installationId: "90001",
        repositoryId: "90002",
        repositoryFullName: "acme/project",
        repositoryUrl: "https://github.com/acme/project",
        defaultBranch: "main",
        branch,
        assemblyPath: "assembly.json",
        remoteHeadSha: "a".repeat(40)
      });
      expect(result.ok, `branch should be rejected: ${JSON.stringify(branch)}`).toBe(false);
      expect(query, `persistence must not run for: ${JSON.stringify(branch)}`).not.toHaveBeenCalled();
    }
  });

  it("rejects an invalid provider default branch before persistence", async () => {
    const { persistence, query } = persistenceWithResponses([]);
    const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
    const result = await adapter.connect(actorId, {
      projectId,
      installationId: "90001",
      repositoryId: "90002",
      repositoryFullName: "acme/project",
      repositoryUrl: "https://github.com/acme/project",
      defaultBranch: "release..broken",
      branch: "main",
      assemblyPath: "assembly.json",
      remoteHeadSha: "a".repeat(40)
    });
    expect(result.ok).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });


  it("updates branch and Assembly path with revision fencing and resets the prior checkpoint", async () => {
    const { persistence, query } = persistenceWithResponses([[row({
      branch: "release/next", assembly_path: "config/assembly.json",
      default_branch: "trunk", sync_status: "idle", sync_revision: 5
    })]]);
    const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
    const result = await adapter.updateConfiguration(actorId, projectId, {
      expectedSyncRevision: 4, branch: "release/next", assemblyPath: "config/assembly.json", defaultBranch: "trunk", remoteHeadSha: sha
    });
    expect(result.ok).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0].text).toContain('"sync_revision" = $3');
    expect(query.mock.calls[0]?.[0].text).toContain('"last_synced_commit_sha" = lower($7)');
    expect(query.mock.calls[0]?.[0].text).toContain('installation."status" = \'active\'');
    expect(query.mock.calls[0]?.[0].values).toEqual([projectId, actorId, 4, "release/next", "config/assembly.json", "trunk", sha]);
  });

  it("rejects invalid configuration before persistence and uses CAS for concurrent sync state", async () => {
    const { persistence, query } = persistenceWithResponses([]);
    const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
    const result = await adapter.updateConfiguration(actorId, projectId, {
      expectedSyncRevision: 1, branch: "bad..ref", assemblyPath: "../assembly.json", defaultBranch: "main"
    });
    expect(result.ok).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });

  it("uses compare-and-swap revision and remote-head checks when starting sync", async () => {
    const { persistence, query } = persistenceWithResponses([[row({
      sync_status: "syncing",
      sync_revision: 2,
      syncing_project_revision: 7,
      sync_base_commit_sha: sha
    })]]);
    const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
    const result = await adapter.beginSync(actorId, projectId, {
      expectedSyncRevision: 1,
      projectRevision: 7,
      expectedHeadSha: null,
      startedAt: "2026-12-31T12:01:00.000Z"
    });
    expect(result.ok).toBe(true);
    expect(query.mock.calls[0]?.[0].text).toContain('"sync_revision" = $3');
    expect(query.mock.calls[0]?.[0].text).toContain('"last_synced_commit_sha" IS NOT DISTINCT FROM $5');
    expect(query.mock.calls[0]?.[0].text).toContain('installation."status" = \'active\'');
    expect(query.mock.calls[0]?.[0].text).toContain('installation."account_type" = \'Organization\'');
    expect(query.mock.calls[0]?.[0].text).toContain('floor(extract(epoch FROM revisioned_workflow."updated_at") * 1000000) = $4::numeric');
    expect(query.mock.calls[0]?.[0].values).toEqual([
      projectId, actorId, 1, 7, null, "2026-12-31T12:01:00.000Z"
    ]);
  });

  it("persists microsecond Project revisions beyond the PostgreSQL 32-bit integer range", async () => {
    const projectRevision = 1_798_000_000_123_456;
    const { persistence, query } = persistenceWithResponses([[row({ sync_status: "syncing", sync_revision: 2, syncing_project_revision: projectRevision, sync_base_commit_sha: sha })]]);
    const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
    const started = await adapter.beginSync(actorId, projectId, { expectedSyncRevision: 1, projectRevision, expectedHeadSha: null, startedAt: "2027-01-01T00:00:00.000Z" });
    expect(started.ok).toBe(true);
    if (started.ok) expect(started.value.syncingProjectRevision).toBe(projectRevision);
    expect(query.mock.calls[0]?.[0].values?.[3]).toBe(projectRevision);
    expect(query.mock.calls[0]?.[0].text).toContain('"syncing_project_revision"::double precision AS "syncing_project_revision"');
  });

  it("returns bigint completion revisions as safe JavaScript numbers", async () => {
    const projectRevision = 1_798_000_000_123_456;
    const commitSha = "b".repeat(40);
    const { persistence, query } = persistenceWithResponses([[row({ last_synced_commit_sha: commitSha, last_synced_project_revision: projectRevision, sync_status: "synced", sync_revision: 3 })]]);
    const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
    const completed = await adapter.completeSync(actorId, projectId, { expectedSyncRevision: 2, projectRevision, commitSha, committedAt: "2027-01-01T00:01:00.000Z" });
    expect(completed.ok).toBe(true);
    if (completed.ok) expect(completed.value.lastSyncedProjectRevision).toBe(projectRevision);
    expect(query.mock.calls[0]?.[0].values?.[3]).toBe(projectRevision);
    expect(query.mock.calls[0]?.[0].text).toContain('"last_synced_project_revision"::double precision AS "last_synced_project_revision"');
  });
  it("rejects stale synchronization writes when the conditional update affects no row", async () => {
    const { persistence } = persistenceWithResponses([[]]);
    const adapter = createPostgresProjectGitHubSyncAdapter(persistence);
    const result = await adapter.beginSync(actorId, projectId, {
      expectedSyncRevision: 4,
      projectRevision: 7,
      expectedHeadSha: sha,
      startedAt: "2026-12-31T12:01:00.000Z"
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PROJECT_GITHUB_STATE_CONFLICT");
  });
});
