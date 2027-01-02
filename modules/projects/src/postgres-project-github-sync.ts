import { failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";
import type {
  ProjectGitHubBinding,
  ProjectGitHubConflict,
  ProjectGitHubSyncPort
} from "./github-sync.js";

interface BindingRow extends Record<string, unknown> {
  project_id: string;
  organization_id: string;
  installation_id: string;
  repository_id: string;
  repository_full_name: string;
  repository_url: string;
  default_branch: string;
  branch: string;
  assembly_path: string;
  last_synced_commit_sha: string | null;
  last_synced_project_revision: number | null;
  syncing_project_revision: number | null;
  sync_base_commit_sha: string | null;
  sync_status: string;
  sync_revision: number;
  conflict: unknown;
  last_error_code: string | null;
  updated_at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{40}$/i;
const INSTALLATION_ID = /^[0-9]{1,32}$/;
const REPOSITORY_ID = /^[0-9]{1,32}$/;
const BRANCH = /^[^\x00-\x20\x7f~^:?*\[\\]+$/;

function validBranch(value: string): boolean {
  return value.length > 0 && value.length <= 255 && value !== "@" && BRANCH.test(value) &&
    !value.includes("..") && !value.includes("@{") &&
    !value.endsWith("/") && !value.endsWith(".") &&
    !value.split("/").some(part => !part || part.startsWith(".") || part.endsWith(".lock"));
}

function validAssemblyPath(value: string): boolean {
  return value.length > 0 && value.length <= 1024 && !value.startsWith("/") &&
    !value.includes("\\") && !value.includes("\0") &&
    !value.split("/").some(part => !part || part === "." || part === "..");
}

const INVALID = { code: "PROJECT_GITHUB_INPUT_INVALID", message: "The GitHub repository binding input is invalid.", retryable: false } as const;
const FORBIDDEN = { code: "PROJECT_GITHUB_FORBIDDEN", message: "The authenticated actor cannot manage this Project's GitHub connection.", retryable: false } as const;
const CONFLICT = { code: "PROJECT_GITHUB_STATE_CONFLICT", message: "The GitHub repository binding changed. Reload it before retrying.", retryable: true } as const;
const UNAVAILABLE = { code: "PROJECT_GITHUB_PERSISTENCE_UNAVAILABLE", message: "The GitHub repository binding could not be persisted.", retryable: true } as const;

function validActor(actorId: string): boolean {
  return typeof actorId === "string" && UUID.test(actorId);
}

function decodeConflict(value: unknown): ProjectGitHubConflict | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (
    !(item.baseCommitSha === null || (typeof item.baseCommitSha === "string" && SHA.test(item.baseCommitSha))) ||
    typeof item.localProjectRevision !== "number" || !Number.isSafeInteger(item.localProjectRevision) || item.localProjectRevision < 1 ||
    typeof item.remoteCommitSha !== "string" || !SHA.test(item.remoteCommitSha) ||
    typeof item.detectedAt !== "string" || !Number.isFinite(Date.parse(item.detectedAt)) ||
    !["remote_advanced", "diverged", "branch_missing", "path_collision"].includes(String(item.reason))
  ) return null;
  return item as unknown as ProjectGitHubConflict;
}

function decode(row: BindingRow): Result<ProjectGitHubBinding> {
  const conflict = decodeConflict(row.conflict);
  if (
    !UUID.test(row.project_id) || !UUID.test(row.organization_id) ||
    !INSTALLATION_ID.test(row.installation_id) || !REPOSITORY_ID.test(row.repository_id) ||
    typeof row.repository_full_name !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(row.repository_full_name) ||
    typeof row.repository_url !== "string" || !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(row.repository_url) ||
    typeof row.default_branch !== "string" || !validBranch(row.default_branch) ||
    typeof row.branch !== "string" || !validBranch(row.branch) ||
    typeof row.assembly_path !== "string" || !validAssemblyPath(row.assembly_path) ||
    !(row.last_synced_commit_sha === null || (typeof row.last_synced_commit_sha === "string" && SHA.test(row.last_synced_commit_sha))) ||
    !(row.last_synced_project_revision === null || (Number.isSafeInteger(row.last_synced_project_revision) && row.last_synced_project_revision! > 0)) ||
    !(row.syncing_project_revision === null || (Number.isSafeInteger(row.syncing_project_revision) && row.syncing_project_revision! > 0)) ||
    !(row.sync_base_commit_sha === null || (typeof row.sync_base_commit_sha === "string" && SHA.test(row.sync_base_commit_sha))) ||
    !["idle", "syncing", "synced", "conflict", "failed", "disconnected"].includes(row.sync_status) ||
    !Number.isSafeInteger(row.sync_revision) || row.sync_revision < 1 ||
    (row.conflict !== null && conflict === null) ||
    typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at))
  ) return failure({ code: "PROJECT_GITHUB_ROW_INVALID", message: "The persisted GitHub repository binding is invalid.", retryable: false });

  return success({
    projectId: row.project_id,
    organizationId: row.organization_id,
    installationId: row.installation_id,
    repositoryId: row.repository_id,
    repositoryFullName: row.repository_full_name,
    repositoryUrl: row.repository_url,
    defaultBranch: row.default_branch,
    branch: row.branch,
    assemblyPath: row.assembly_path,
    lastSyncedCommitSha: row.last_synced_commit_sha,
    lastSyncedProjectRevision: row.last_synced_project_revision,
    syncingProjectRevision: row.syncing_project_revision,
    syncBaseCommitSha: row.sync_base_commit_sha,
    syncStatus: row.sync_status as ProjectGitHubBinding["syncStatus"],
    syncRevision: row.sync_revision,
    conflict,
    lastErrorCode: row.last_error_code,
    updatedAt: row.updated_at
  });
}

const RETURNING = `"project_id", "organization_id", "installation_id", "repository_id",
  "repository_full_name", "repository_url", "default_branch", "branch", "assembly_path",
  "last_synced_commit_sha", "last_synced_project_revision"::double precision AS "last_synced_project_revision",
  "syncing_project_revision"::double precision AS "syncing_project_revision",
  "sync_base_commit_sha", "sync_status", "sync_revision", "conflict", "last_error_code",
  to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"`;

function decodeFirst(rows: readonly BindingRow[]): Result<ProjectGitHubBinding> {
  return rows[0] ? decode(rows[0]) : failure(CONFLICT);
}

function authorizedProjectExistsSql(role: "read" | "write" | "admin"): string {
  const workspaceRoles = role === "read" ? "'admin', 'editor', 'viewer'" : role === "write" ? "'admin', 'editor'" : "'admin'";
  const organizationRoles = role === "admin" ? "'owner', 'admin'" : "'owner', 'admin', 'member'";
  return `EXISTS (
    SELECT 1 FROM "workflows" AS workflow
    INNER JOIN "workspaces" AS workspace ON workspace."id" = workflow."workspace_id"
    INNER JOIN "workspace_memberships" AS wm
      ON wm."workspace_id" = workspace."id" AND wm."organization_id" = workspace."organization_id"
      AND wm."user_id" = $2::uuid AND wm."role" IN (${workspaceRoles})
    INNER JOIN "organization_memberships" AS om
      ON om."organization_id" = workspace."organization_id" AND om."user_id" = $2::uuid
      AND om."role" IN (${organizationRoles})
    WHERE workflow."id" = $1::uuid
  )`;
}

/** PostgreSQL implementation; all state changes use compare-and-swap revisions. */
export function createPostgresProjectGitHubSyncAdapter(persistence: PersistencePort): ProjectGitHubSyncPort {
  return {
    async getBinding(actorId, projectId) {
      if (!validActor(actorId) || !UUID.test(projectId)) return failure(INVALID);
      const result = await persistence.query<BindingRow>({
        text: `SELECT binding."project_id", binding."organization_id", binding."installation_id",
          binding."repository_id", binding."repository_full_name", binding."repository_url",
          binding."default_branch", binding."branch", binding."assembly_path",
          binding."last_synced_commit_sha", binding."last_synced_project_revision"::double precision AS "last_synced_project_revision",
          binding."syncing_project_revision"::double precision AS "syncing_project_revision", binding."sync_base_commit_sha",
          binding."sync_status", binding."sync_revision", binding."conflict", binding."last_error_code",
          to_char(binding."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"
        FROM "project_github_repositories" AS binding
        WHERE binding."project_id" = $1::uuid AND ${authorizedProjectExistsSql("read")}`,
        values: [projectId, actorId]
      });
      if (!result.ok) return failure(UNAVAILABLE);
      if (!result.value[0]) return success(null);
      return decode(result.value[0]);
    },

    async connect(actorId, input) {
      if (
        !validActor(actorId) || !UUID.test(input?.projectId ?? "") ||
        !INSTALLATION_ID.test(input?.installationId ?? "") || !REPOSITORY_ID.test(input?.repositoryId ?? "") ||
        typeof input?.repositoryFullName !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.repositoryFullName) ||
        typeof input?.repositoryUrl !== "string" || input.repositoryUrl !== `https://github.com/${input.repositoryFullName}` ||
        typeof input?.defaultBranch !== "string" || !validBranch(input.defaultBranch) ||
        typeof input?.branch !== "string" || !validBranch(input.branch) ||
        typeof input?.assemblyPath !== "string" || !validAssemblyPath(input.assemblyPath) ||
        typeof input?.remoteHeadSha !== "string" || !SHA.test(input.remoteHeadSha)
      ) return failure(INVALID);

      const result = await persistence.query<BindingRow>({
        text: `INSERT INTO "project_github_repositories"
          ("project_id", "workspace_id", "organization_id", "installation_id", "repository_id",
           "repository_full_name", "repository_url", "default_branch", "branch", "assembly_path", "last_synced_commit_sha")
        SELECT workflow."id", workspace."id", workspace."organization_id", installation."installation_id",
          $4, $5, $6, $7, $8, $9, lower($10)
        FROM "workflows" AS workflow
        INNER JOIN "workspaces" AS workspace ON workspace."id" = workflow."workspace_id"
        INNER JOIN "organization_github_installations" AS installation
          ON installation."organization_id" = workspace."organization_id"
          AND installation."installation_id" = $3 AND installation."status" = 'active'
          AND installation."account_type" = 'Organization'
        INNER JOIN "workspace_memberships" AS wm
          ON wm."workspace_id" = workspace."id" AND wm."organization_id" = workspace."organization_id"
          AND wm."user_id" = $2::uuid AND wm."role" = 'admin'
        INNER JOIN "organization_memberships" AS om
          ON om."organization_id" = workspace."organization_id" AND om."user_id" = $2::uuid
          AND om."role" IN ('owner', 'admin')
        WHERE workflow."id" = $1::uuid
          AND lower(split_part($5, '/', 1)) = lower(installation."account_login")
        ON CONFLICT DO NOTHING
        RETURNING ${RETURNING}`,
        values: [input.projectId, actorId, input.installationId, input.repositoryId,
          input.repositoryFullName, input.repositoryUrl, input.defaultBranch, input.branch, input.assemblyPath, input.remoteHeadSha]
      });
      if (!result.ok) return failure(UNAVAILABLE);
      if (result.value[0]) return decode(result.value[0]);

      const adminCheck = await persistence.query<{ allowed: boolean }>({
        text: `SELECT ${authorizedProjectExistsSql("admin")} AS "allowed"`,
        values: [input.projectId, actorId]
      });
      if (!adminCheck.ok) return failure(UNAVAILABLE);
      if (adminCheck.value[0]?.allowed !== true) return failure(FORBIDDEN);

      const existing = await this.getBinding(actorId, input.projectId);
      if (!existing.ok) return existing;
      if (!existing.value) return failure(FORBIDDEN);
      const binding = existing.value;
      if (
        binding.installationId === input.installationId && binding.repositoryId === input.repositoryId &&
        binding.repositoryFullName === input.repositoryFullName && binding.repositoryUrl === input.repositoryUrl &&
        binding.defaultBranch === input.defaultBranch && binding.branch === input.branch &&
        binding.assemblyPath === input.assemblyPath
      ) return success(binding);
      return failure(CONFLICT);
    },

    async updateConfiguration(actorId, projectId, input) {
      if (!validActor(actorId) || !UUID.test(projectId) ||
        !Number.isSafeInteger(input?.expectedSyncRevision) || input.expectedSyncRevision < 1 ||
        typeof input.branch !== "string" || !validBranch(input.branch) ||
        typeof input.defaultBranch !== "string" || !validBranch(input.defaultBranch) ||
        typeof input.remoteHeadSha !== "string" || !SHA.test(input.remoteHeadSha) ||
        typeof input.assemblyPath !== "string" || !validAssemblyPath(input.assemblyPath)) return failure(INVALID);
      const result = await persistence.query<BindingRow>({
        text: `UPDATE "project_github_repositories" AS binding SET
          "branch" = $4, "assembly_path" = $5, "default_branch" = $6,
          "last_synced_commit_sha" = lower($7), "last_synced_project_revision" = NULL,
          "syncing_project_revision" = NULL, "sync_base_commit_sha" = NULL,
          "sync_status" = 'idle', "conflict" = NULL, "last_error_code" = NULL,
          "sync_revision" = binding."sync_revision" + 1, "updated_at" = now()
        WHERE binding."project_id" = $1::uuid AND binding."sync_revision" = $3
          AND binding."sync_status" IN ('idle', 'synced', 'failed', 'conflict')
          AND EXISTS (
            SELECT 1 FROM "organization_github_installations" AS installation
            WHERE installation."organization_id" = binding."organization_id"
              AND installation."installation_id" = binding."installation_id"
              AND installation."status" = 'active'
              AND installation."account_type" = 'Organization'
          )
          AND ${authorizedProjectExistsSql("admin")}
        RETURNING ${RETURNING}`,
        values: [projectId, actorId, input.expectedSyncRevision, input.branch, input.assemblyPath, input.defaultBranch, input.remoteHeadSha]
      });
      if (!result.ok) return failure(UNAVAILABLE);
      return decodeFirst(result.value);
    },

    async beginSync(actorId, projectId, input) {
      if (!validActor(actorId) || !UUID.test(projectId) ||
        !Number.isSafeInteger(input?.expectedSyncRevision) || input.expectedSyncRevision < 1 ||
        !Number.isSafeInteger(input?.projectRevision) || input.projectRevision < 1 ||
        !(input.expectedHeadSha === null || (typeof input.expectedHeadSha === "string" && SHA.test(input.expectedHeadSha))) ||
        !Number.isFinite(Date.parse(input.startedAt))) return failure(INVALID);
      const result = await persistence.query<BindingRow>({
        text: `UPDATE "project_github_repositories" AS binding SET
          "sync_status" = 'syncing', "syncing_project_revision" = $4,
          "sync_base_commit_sha" = $5, "conflict" = NULL, "last_error_code" = NULL,
          "sync_revision" = binding."sync_revision" + 1, "updated_at" = $6::timestamptz
        WHERE binding."project_id" = $1::uuid AND binding."sync_revision" = $3
          AND binding."sync_status" IN ('idle', 'synced', 'failed')
          AND binding."last_synced_commit_sha" IS NOT DISTINCT FROM $5
          AND EXISTS (
            SELECT 1 FROM "organization_github_installations" AS installation
            WHERE installation."organization_id" = binding."organization_id"
              AND installation."installation_id" = binding."installation_id"
              AND installation."status" = 'active'
              AND installation."account_type" = 'Organization'
          )
          AND EXISTS (
            SELECT 1 FROM "workflows" AS revisioned_workflow
            WHERE revisioned_workflow."id" = binding."project_id"
              AND floor(extract(epoch FROM revisioned_workflow."updated_at") * 1000000) = $4::numeric
          )
          AND ${authorizedProjectExistsSql("write")}
        RETURNING ${RETURNING}`,
        values: [projectId, actorId, input.expectedSyncRevision, input.projectRevision, input.expectedHeadSha, input.startedAt]
      });
      if (!result.ok) return failure(UNAVAILABLE);
      return decodeFirst(result.value);
    },

    async completeSync(actorId, projectId, input) {
      if (!validActor(actorId) || !UUID.test(projectId) ||
        !Number.isSafeInteger(input?.expectedSyncRevision) || input.expectedSyncRevision < 2 ||
        !Number.isSafeInteger(input?.projectRevision) || input.projectRevision < 1 ||
        typeof input.commitSha !== "string" || !SHA.test(input.commitSha) ||
        !Number.isFinite(Date.parse(input.committedAt))) return failure(INVALID);
      const result = await persistence.query<BindingRow>({
        text: `UPDATE "project_github_repositories" AS binding SET
          "last_synced_commit_sha" = lower($5), "last_synced_project_revision" = $4,
          "syncing_project_revision" = NULL, "sync_base_commit_sha" = NULL,
          "sync_status" = 'synced', "conflict" = NULL, "last_error_code" = NULL,
          "sync_revision" = binding."sync_revision" + 1, "updated_at" = $6::timestamptz
        WHERE binding."project_id" = $1::uuid AND binding."sync_revision" = $3
          AND binding."sync_status" = 'syncing' AND binding."syncing_project_revision" = $4
          AND EXISTS (
            SELECT 1 FROM "organization_github_installations" AS installation
            WHERE installation."organization_id" = binding."organization_id"
              AND installation."installation_id" = binding."installation_id"
              AND installation."status" = 'active'
              AND installation."account_type" = 'Organization'
          )
          AND EXISTS (
            SELECT 1 FROM "workflows" AS revisioned_workflow
            WHERE revisioned_workflow."id" = binding."project_id"
              AND floor(extract(epoch FROM revisioned_workflow."updated_at") * 1000000) = $4::numeric
          )
          AND ${authorizedProjectExistsSql("write")}
        RETURNING ${RETURNING}`,
        values: [projectId, actorId, input.expectedSyncRevision, input.projectRevision, input.commitSha, input.committedAt]
      });
      if (!result.ok) return failure(UNAVAILABLE);
      return decodeFirst(result.value);
    },

    async recordConflict(actorId, projectId, input) {
      const conflict = input?.conflict;
      if (!validActor(actorId) || !UUID.test(projectId) ||
        !Number.isSafeInteger(input?.expectedSyncRevision) || input.expectedSyncRevision < 2 ||
        !conflict || !Number.isSafeInteger(conflict.localProjectRevision) || conflict.localProjectRevision < 1 ||
        !(conflict.baseCommitSha === null || (typeof conflict.baseCommitSha === "string" && SHA.test(conflict.baseCommitSha))) ||
        typeof conflict.remoteCommitSha !== "string" || !SHA.test(conflict.remoteCommitSha) ||
        !Number.isFinite(Date.parse(conflict.detectedAt)) ||
        !["remote_advanced", "diverged", "branch_missing", "path_collision"].includes(conflict.reason)
      ) return failure(INVALID);
      const result = await persistence.query<BindingRow>({
        text: `UPDATE "project_github_repositories" AS binding SET
          "sync_status" = 'conflict', "syncing_project_revision" = NULL,
          "sync_base_commit_sha" = NULL, "conflict" = $4::jsonb, "last_error_code" = NULL,
          "sync_revision" = binding."sync_revision" + 1, "updated_at" = $5::timestamptz
        WHERE binding."project_id" = $1::uuid AND binding."sync_revision" = $3
          AND binding."sync_status" = 'syncing' AND ${authorizedProjectExistsSql("write")}
        RETURNING ${RETURNING}`,
        values: [projectId, actorId, input.expectedSyncRevision, JSON.stringify(conflict), conflict.detectedAt]
      });
      if (!result.ok) return failure(UNAVAILABLE);
      return decodeFirst(result.value);
    },

    async recordFailure(actorId, projectId, input) {
      if (!validActor(actorId) || !UUID.test(projectId) ||
        !Number.isSafeInteger(input?.expectedSyncRevision) || input.expectedSyncRevision < 2 ||
        typeof input.errorCode !== "string" || !/^[A-Z0-9_.-]{1,128}$/.test(input.errorCode)) return failure(INVALID);
      const result = await persistence.query<BindingRow>({
        text: `UPDATE "project_github_repositories" AS binding SET
          "sync_status" = 'failed', "syncing_project_revision" = NULL,
          "sync_base_commit_sha" = NULL, "conflict" = NULL, "last_error_code" = $4,
          "sync_revision" = binding."sync_revision" + 1, "updated_at" = now()
        WHERE binding."project_id" = $1::uuid AND binding."sync_revision" = $3
          AND binding."sync_status" = 'syncing' AND ${authorizedProjectExistsSql("write")}
        RETURNING ${RETURNING}`,
        values: [projectId, actorId, input.expectedSyncRevision, input.errorCode]
      });
      if (!result.ok) return failure(UNAVAILABLE);
      return decodeFirst(result.value);
    },

    async disconnect(actorId, projectId, expectedSyncRevision) {
      if (!validActor(actorId) || !UUID.test(projectId) ||
        !Number.isSafeInteger(expectedSyncRevision) || expectedSyncRevision < 1) return failure(INVALID);
      const result = await persistence.query({
        text: `DELETE FROM "project_github_repositories" AS binding
          WHERE binding."project_id" = $1::uuid AND binding."sync_revision" = $3
            AND binding."sync_status" <> 'syncing' AND ${authorizedProjectExistsSql("admin")}
          RETURNING binding."project_id"`,
        values: [projectId, actorId, expectedSyncRevision]
      });
      if (!result.ok) return failure(UNAVAILABLE);
      return result.value.length === 1 ? success(undefined) : failure(CONFLICT);
    }
  };
}
