import { createPortToken, failure, success } from "@repo/core/client";
import type { Result } from "@repo/core/client";

export type ProjectGitHubSyncStatus = "idle" | "syncing" | "synced" | "conflict" | "failed" | "disconnected";

export interface ProjectGitHubConflict {
  readonly baseCommitSha: string | null;
  readonly localProjectRevision: number;
  readonly remoteCommitSha: string;
  readonly detectedAt: string;
  readonly reason: "remote_advanced" | "diverged" | "branch_missing" | "path_collision";
}

/** Persisted project-to-repository identity and synchronization checkpoint. */
export interface ProjectGitHubBinding {
  readonly projectId: string;
  readonly organizationId: string;
  readonly installationId: string;
  readonly repositoryId: string;
  readonly repositoryFullName: string;
  readonly repositoryUrl: string;
  readonly defaultBranch: string;
  readonly branch: string;
  readonly assemblyPath: string;
  readonly lastSyncedCommitSha: string | null;
  readonly lastSyncedProjectRevision: number | null;
  readonly syncingProjectRevision: number | null;
  readonly syncBaseCommitSha: string | null;
  readonly syncStatus: ProjectGitHubSyncStatus;
  readonly syncRevision: number;
  readonly conflict: ProjectGitHubConflict | null;
  readonly lastErrorCode: string | null;
  readonly updatedAt: string;
}

export interface BeginProjectGitHubSyncInput {
  readonly expectedSyncRevision: number;
  readonly projectRevision: number;
  readonly expectedHeadSha: string | null;
  readonly startedAt: string;
}

export interface CompleteProjectGitHubSyncInput {
  readonly expectedSyncRevision: number;
  readonly projectRevision: number;
  readonly commitSha: string;
  readonly committedAt: string;
}

export interface ProjectGitHubSyncPort {
  getBinding(actorId: string, projectId: string): Promise<Result<ProjectGitHubBinding | null>>;
  connect(actorId: string, input: {
    readonly projectId: string;
    readonly installationId: string;
    readonly repositoryId: string;
    readonly repositoryFullName: string;
    readonly repositoryUrl: string;
    readonly defaultBranch: string;
    readonly branch: string;
    readonly assemblyPath: string;
    readonly remoteHeadSha: string;
  }): Promise<Result<ProjectGitHubBinding>>;
  updateConfiguration(actorId: string, projectId: string, input: { readonly expectedSyncRevision: number; readonly branch: string; readonly assemblyPath: string; readonly defaultBranch: string; readonly remoteHeadSha: string }): Promise<Result<ProjectGitHubBinding>>;
  beginSync(actorId: string, projectId: string, input: BeginProjectGitHubSyncInput): Promise<Result<ProjectGitHubBinding>>;
  completeSync(actorId: string, projectId: string, input: CompleteProjectGitHubSyncInput): Promise<Result<ProjectGitHubBinding>>;
  recordConflict(actorId: string, projectId: string, input: {
    readonly expectedSyncRevision: number;
    readonly conflict: ProjectGitHubConflict;
  }): Promise<Result<ProjectGitHubBinding>>;
  recordFailure(actorId: string, projectId: string, input: {
    readonly expectedSyncRevision: number;
    readonly errorCode: string;
  }): Promise<Result<ProjectGitHubBinding>>;
  disconnect(actorId: string, projectId: string, expectedSyncRevision: number): Promise<Result<void>>;
}

const CONFLICT = {
  code: "PROJECT_GITHUB_SYNC_CONFLICT",
  message: "The repository synchronization state changed. Reload it before retrying.",
  retryable: true
} as const;
const INVALID = {
  code: "PROJECT_GITHUB_SYNC_INPUT_INVALID",
  message: "The repository synchronization input is invalid.",
  retryable: false
} as const;

const SHA = /^[0-9a-f]{40}$/i;
/** Pure state transition used by adapters and tests to prevent stale sync completion. */
export function beginProjectGitHubSync(
  binding: ProjectGitHubBinding,
  input: BeginProjectGitHubSyncInput
): Result<ProjectGitHubBinding> {
  if (
    !Number.isSafeInteger(input.expectedSyncRevision) || input.expectedSyncRevision < 1 ||
    !Number.isSafeInteger(input.projectRevision) || input.projectRevision < 1 ||
    (input.expectedHeadSha !== null && !SHA.test(input.expectedHeadSha)) ||
    !Number.isFinite(Date.parse(input.startedAt))
  ) return failure(INVALID);
  if (binding.syncRevision !== input.expectedSyncRevision ||
      !["idle", "synced", "failed"].includes(binding.syncStatus) ||
      binding.lastSyncedCommitSha !== input.expectedHeadSha) return failure(CONFLICT);
  return success({
    ...binding,
    syncStatus: "syncing",
    syncingProjectRevision: input.projectRevision,
    syncBaseCommitSha: input.expectedHeadSha,
    conflict: null,
    lastErrorCode: null,
    syncRevision: binding.syncRevision + 1,
    updatedAt: input.startedAt
  });
}

export function completeProjectGitHubSync(
  binding: ProjectGitHubBinding,
  input: CompleteProjectGitHubSyncInput
): Result<ProjectGitHubBinding> {
  if (
    !Number.isSafeInteger(input.expectedSyncRevision) || input.expectedSyncRevision < 1 ||
    !Number.isSafeInteger(input.projectRevision) || input.projectRevision < 1 ||
    !SHA.test(input.commitSha) ||
    !Number.isFinite(Date.parse(input.committedAt))
  ) return failure(INVALID);
  if (binding.syncRevision !== input.expectedSyncRevision ||
      binding.syncStatus !== "syncing" ||
      binding.syncingProjectRevision !== input.projectRevision) return failure(CONFLICT);
  return success({
    ...binding,
    lastSyncedCommitSha: input.commitSha.toLowerCase(),
    lastSyncedProjectRevision: input.projectRevision,
    syncingProjectRevision: null,
    syncBaseCommitSha: null,
    syncStatus: "synced",
    conflict: null,
    lastErrorCode: null,
    syncRevision: binding.syncRevision + 1,
    updatedAt: input.committedAt
  });
}

export function recordProjectGitHubConflict(
  binding: ProjectGitHubBinding,
  expectedSyncRevision: number,
  conflict: ProjectGitHubConflict
): Result<ProjectGitHubBinding> {
  if (
    !Number.isSafeInteger(expectedSyncRevision) || expectedSyncRevision < 2 ||
    !Number.isSafeInteger(conflict.localProjectRevision) || conflict.localProjectRevision < 1 ||
    (conflict.baseCommitSha !== null && !SHA.test(conflict.baseCommitSha)) ||
    !SHA.test(conflict.remoteCommitSha) ||
    !Number.isFinite(Date.parse(conflict.detectedAt)) ||
    !["remote_advanced", "diverged", "branch_missing", "path_collision"].includes(conflict.reason)
  ) return failure(INVALID);
  if (binding.syncRevision !== expectedSyncRevision || binding.syncStatus !== "syncing") return failure(CONFLICT);
  return success({
    ...binding,
    syncStatus: "conflict",
    syncingProjectRevision: null,
    syncBaseCommitSha: null,
    conflict: { ...conflict, remoteCommitSha: conflict.remoteCommitSha.toLowerCase() },
    lastErrorCode: null,
    syncRevision: binding.syncRevision + 1,
    updatedAt: conflict.detectedAt
  });
}

export const projectGitHubSyncPort = createPortToken<ProjectGitHubSyncPort>("projects.github-sync");
