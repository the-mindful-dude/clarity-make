import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar
} from "drizzle-orm/pg-core";
import { organizations } from "./organizationSchema.js";
import { workspaces } from "./workspaceSchema.js";
import { workflows } from "./workflowSchema.js";

/**
 * Non-secret projection of a GitHub App installation authorized for an
 * Organization. Installation credentials are managed outside this table.
 */
export const organizationGitHubInstallations = pgTable("organization_github_installations", {
  organizationId: uuid("organization_id").primaryKey(),
  installationId: varchar("installation_id", { length: 32 }).notNull(),
  accountLogin: varchar("account_login", { length: 39 }).notNull(),
  accountType: text("account_type").notNull(),
  status: text("status").notNull().default("active"),
  providerUpdatedAt: timestamp("provider_updated_at", { withTimezone: true }).notNull().defaultNow(),
  installedAt: timestamp("installed_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  organizationFk: foreignKey({
    name: "organization_github_installations_organization_fk",
    columns: [table.organizationId],
    foreignColumns: [organizations.id]
  }).onDelete("cascade"),
  installationUnique: uniqueIndex("organization_github_installations_installation_id_uidx").on(table.installationId),
  organizationInstallationUnique: uniqueIndex("organization_github_installations_org_installation_uidx").on(table.organizationId, table.installationId),
  accountIdx: index("organization_github_installations_account_idx").on(table.accountLogin),
  accountTypeCheck: check("organization_github_installations_account_type_check", sql`${table.accountType} IN ('Organization', 'User')`),
  statusCheck: check("organization_github_installations_status_check", sql`${table.status} IN ('active', 'suspended', 'uninstalled')`),
  installationIdCheck: check("organization_github_installations_installation_id_check", sql`${table.installationId} ~ '^[0-9]+$'`),
  accountLoginCheck: check("organization_github_installations_account_login_check", sql`length(btrim(${table.accountLogin})) > 0`)
}));

/**
 * One durable GitHub repository binding per workflow-backed Project.
 * The composite tenant FKs prevent a binding from crossing Workspace or
 * Organization boundaries even when written outside application services.
 */
export const projectGitHubRepositories = pgTable("project_github_repositories", {
  projectId: uuid("project_id").primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  installationId: varchar("installation_id", { length: 32 }).notNull(),
  repositoryId: varchar("repository_id", { length: 32 }).notNull(),
  repositoryFullName: varchar("repository_full_name", { length: 100 }).notNull(),
  repositoryUrl: text("repository_url").notNull(),
  defaultBranch: varchar("default_branch", { length: 255 }).notNull(),
  branch: varchar("branch", { length: 255 }).notNull(),
  assemblyPath: varchar("assembly_path", { length: 1024 }).notNull().default("assembly.json"),
  lastSyncedCommitSha: varchar("last_synced_commit_sha", { length: 40 }),
  lastSyncedProjectRevision: bigint("last_synced_project_revision", { mode: "number" }),
  syncingProjectRevision: bigint("syncing_project_revision", { mode: "number" }),
  syncBaseCommitSha: varchar("sync_base_commit_sha", { length: 40 }),
  syncStatus: text("sync_status").notNull().default("idle"),
  syncRevision: integer("sync_revision").notNull().default(1),
  conflict: jsonb("conflict"),
  lastErrorCode: varchar("last_error_code", { length: 128 }),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  projectWorkspaceUnique: uniqueIndex("project_github_repositories_project_workspace_uidx").on(table.projectId, table.workspaceId),
  repositoryUnique: uniqueIndex("project_github_repositories_repository_id_uidx").on(table.repositoryId),
  fullNameUnique: uniqueIndex("project_github_repositories_installation_full_name_uidx").on(table.installationId, table.repositoryFullName),
  workspaceStatusIdx: index("project_github_repositories_workspace_status_idx").on(table.workspaceId, table.syncStatus, table.updatedAt),
  workspaceOrganizationFk: foreignKey({
    name: "project_github_repositories_workspace_organization_fk",
    columns: [table.workspaceId, table.organizationId],
    foreignColumns: [workspaces.id, workspaces.organizationId]
  }).onDelete("cascade"),
  projectWorkspaceFk: foreignKey({
    name: "project_github_repositories_project_workspace_fk",
    columns: [table.projectId, table.workspaceId],
    foreignColumns: [workflows.id, workflows.workspaceId]
  }).onDelete("cascade"),
  installationOrganizationFk: foreignKey({
    name: "project_github_repositories_installation_organization_fk",
    columns: [table.organizationId, table.installationId],
    foreignColumns: [organizationGitHubInstallations.organizationId, organizationGitHubInstallations.installationId]
  }).onDelete("restrict"),
  syncStatusCheck: check("project_github_repositories_sync_status_check", sql`${table.syncStatus} IN ('idle', 'syncing', 'synced', 'conflict', 'failed', 'disconnected')`),
  syncRevisionCheck: check("project_github_repositories_sync_revision_check", sql`${table.syncRevision} > 0`),
  projectRevisionCheck: check("project_github_repositories_project_revision_check", sql`(${table.lastSyncedProjectRevision} IS NULL OR ${table.lastSyncedProjectRevision} > 0) AND (${table.syncingProjectRevision} IS NULL OR ${table.syncingProjectRevision} > 0)`),
  shaCheck: check("project_github_repositories_sha_check", sql`(${table.lastSyncedCommitSha} IS NULL OR ${table.lastSyncedCommitSha} ~ '^[0-9a-f]{40}$') AND (${table.syncBaseCommitSha} IS NULL OR ${table.syncBaseCommitSha} ~ '^[0-9a-f]{40}$')`),
  branchCheck: check("project_github_repositories_branch_check", sql`length(btrim(${table.defaultBranch})) > 0 AND length(btrim(${table.branch})) > 0`),
  repoNameCheck: check("project_github_repositories_full_name_check", sql`${table.repositoryFullName} ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'`),
  repoUrlCheck: check("project_github_repositories_url_check", sql`${table.repositoryUrl} ~ '^https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/?$'`),
  syncStateCheck: check("project_github_repositories_sync_state_check", sql`(${table.syncStatus} = 'syncing' AND ${table.syncingProjectRevision} IS NOT NULL) OR (${table.syncStatus} <> 'syncing' AND ${table.syncingProjectRevision} IS NULL)`),
  conflictStateCheck: check("project_github_repositories_conflict_state_check", sql`(${table.syncStatus} = 'conflict' AND ${table.conflict} IS NOT NULL) OR (${table.syncStatus} <> 'conflict' AND ${table.conflict} IS NULL)`)
}));

/** Idempotency ledger for authenticated GitHub App installation lifecycle webhooks. */
export const githubInstallationWebhookDeliveries = pgTable("github_installation_webhook_deliveries", {
  deliveryId: varchar("delivery_id", { length: 36 }).primaryKey(),
  installationId: varchar("installation_id", { length: 32 }).notNull(),
  action: text("action").notNull(),
  providerUpdatedAt: timestamp("provider_updated_at", { withTimezone: true }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  installationFk: foreignKey({
    name: "github_installation_webhook_deliveries_installation_fk",
    columns: [table.installationId],
    foreignColumns: [organizationGitHubInstallations.installationId]
  }).onDelete("cascade"),
  actionCheck: check("github_installation_webhook_deliveries_action_check", sql`${table.action} IN ('suspend', 'unsuspend', 'deleted')`),
  deliveryIdCheck: check("github_installation_webhook_deliveries_delivery_id_check", sql`${table.deliveryId} ~ '^[0-9a-f-]{36}$'`),
  installationIdCheck: check("github_installation_webhook_deliveries_installation_id_check", sql`${table.installationId} ~ '^[0-9]+$'`)
}));
