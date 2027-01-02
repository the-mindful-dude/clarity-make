import { describe, expect, it } from "vitest";
import {
  beginProjectGitHubSync,
  completeProjectGitHubSync,
  recordProjectGitHubConflict
} from "../src/github-sync.js";
import type { ProjectGitHubBinding } from "../src/github-sync.js";

const BASE = "a".repeat(40);
const NEXT = "b".repeat(40);
const binding: ProjectGitHubBinding = {
  projectId: "00000000-0000-4000-8000-000000000001",
  organizationId: "00000000-0000-4000-8000-000000000002",
  installationId: "12345",
  repositoryId: "67890",
  repositoryFullName: "acme/project-one",
  repositoryUrl: "https://github.com/acme/project-one",
  defaultBranch: "main",
  branch: "main",
  assemblyPath: "assembly.json",
  lastSyncedCommitSha: BASE,
  lastSyncedProjectRevision: 4,
  syncingProjectRevision: null,
  syncBaseCommitSha: null,
  syncStatus: "synced",
  syncRevision: 7,
  conflict: null,
  lastErrorCode: null,
  updatedAt: "2026-12-31T12:00:00.000Z"
};

describe("project GitHub synchronization state", () => {
  it("starts a sync only from the expected persisted revision and remote head", () => {
    const result = beginProjectGitHubSync(binding, {
      expectedSyncRevision: 7,
      projectRevision: 5,
      expectedHeadSha: BASE,
      startedAt: "2026-12-31T12:01:00.000Z"
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.syncStatus).toBe("syncing");
      expect(result.value.syncRevision).toBe(8);
      expect(result.value.syncingProjectRevision).toBe(5);
      expect(result.value.syncBaseCommitSha).toBe(BASE);
    }
  });

  it("rejects stale state and an unexpected remote head", () => {
    expect(beginProjectGitHubSync(binding, {
      expectedSyncRevision: 6,
      projectRevision: 5,
      expectedHeadSha: BASE,
      startedAt: "2026-12-31T12:01:00.000Z"
    }).ok).toBe(false);
    expect(beginProjectGitHubSync(binding, {
      expectedSyncRevision: 7,
      projectRevision: 5,
      expectedHeadSha: NEXT,
      startedAt: "2026-12-31T12:01:00.000Z"
    }).ok).toBe(false);
  });

  it("commits only the project revision captured when sync began", () => {
    const started = beginProjectGitHubSync(binding, {
      expectedSyncRevision: 7,
      projectRevision: 5,
      expectedHeadSha: BASE,
      startedAt: "2026-12-31T12:01:00.000Z"
    });
    if (!started.ok) throw new Error("expected sync to start");
    expect(completeProjectGitHubSync(started.value, {
      expectedSyncRevision: 8,
      projectRevision: 6,
      commitSha: NEXT,
      committedAt: "2026-12-31T12:05:00.000Z"
    }).ok).toBe(false);
    const completed = completeProjectGitHubSync(started.value, {
      expectedSyncRevision: 8,
      projectRevision: 5,
      commitSha: NEXT,
      committedAt: "2026-12-31T12:05:00.000Z"
    });
    expect(completed.ok).toBe(true);
    if (completed.ok) {
      expect(completed.value.lastSyncedCommitSha).toBe(NEXT);
      expect(completed.value.lastSyncedProjectRevision).toBe(5);
      expect(completed.value.syncStatus).toBe("synced");
      expect(completed.value.syncingProjectRevision).toBeNull();
      expect(completed.value.syncRevision).toBe(9);
    }
  });

  it("records a remote divergence without advancing the successful checkpoint", () => {
    const started = beginProjectGitHubSync(binding, {
      expectedSyncRevision: 7,
      projectRevision: 5,
      expectedHeadSha: BASE,
      startedAt: "2026-12-31T12:01:00.000Z"
    });
    if (!started.ok) throw new Error("expected sync to start");
    const result = recordProjectGitHubConflict(started.value, 8, {
      baseCommitSha: BASE,
      localProjectRevision: 5,
      remoteCommitSha: NEXT,
      detectedAt: "2026-12-31T12:05:00.000Z",
      reason: "diverged"
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.syncStatus).toBe("conflict");
      expect(result.value.lastSyncedCommitSha).toBe(BASE);
      expect(result.value.conflict?.remoteCommitSha).toBe(NEXT);
    }
  });

  it("does not silently clear an unresolved conflict by starting another sync", () => {
    const conflict = {
      ...binding,
      syncStatus: "conflict" as const,
      syncRevision: 9,
      conflict: {
        baseCommitSha: BASE,
        localProjectRevision: 5,
        remoteCommitSha: NEXT,
        detectedAt: "2026-12-31T12:05:00.000Z",
        reason: "diverged" as const
      }
    };
    expect(beginProjectGitHubSync(conflict, {
      expectedSyncRevision: 9,
      projectRevision: 5,
      expectedHeadSha: BASE,
      startedAt: "2026-12-31T12:01:00.000Z"
    }).ok).toBe(false);
  });
});
