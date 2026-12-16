import { sql } from "drizzle-orm";
import {
  check,
  boolean,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar
} from "drizzle-orm/pg-core";
import { organizationMemberships, organizations } from "./organizationSchema.js";
import { users } from "./authSchema.js";

export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
  isPersonal: boolean("is_personal").notNull().default(false),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow()
}, (table) => ({
  idOrganizationUnique: uniqueIndex("workspaces_id_organization_id_unique")
    .on(table.id, table.organizationId),
  personalOrganizationUnique: uniqueIndex("workspaces_one_personal_per_organization_unique")
    .on(table.organizationId)
    .where(sql`${table.isPersonal} = true`),
  organizationIdx: index("workspaces_organization_id_idx").on(table.organizationId),
  ownerIdx: index("workspaces_user_id_idx").on(table.userId),
  nameCheck: check("workspaces_name_check", sql`length(btrim(${table.name})) > 0`)
}));

export const workspaceMemberships = pgTable("workspace_memberships", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  userId: uuid("user_id").notNull(),
  role: text("role").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  workspaceOrganizationFk: foreignKey({
    name: "workspace_memberships_workspace_organization_fk",
    columns: [table.workspaceId, table.organizationId],
    foreignColumns: [workspaces.id, workspaces.organizationId]
  }).onDelete("cascade"),
  organizationMembershipFk: foreignKey({
    name: "workspace_memberships_organization_membership_fk",
    columns: [table.organizationId, table.userId],
    foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userId]
  }).onDelete("cascade"),
  workspaceUserUnique: uniqueIndex("workspace_memberships_workspace_user_unique")
    .on(table.workspaceId, table.userId),
  roleCheck: check(
    "workspace_memberships_role_check",
    sql`${table.role} IN ('admin', 'editor', 'viewer')`
  ),
  userWorkspaceIdx: index("workspace_memberships_user_workspace_idx").on(table.userId, table.workspaceId)
}));

export const workspaceInvitations = pgTable("workspace_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  normalizedEmail: varchar("normalized_email", { length: 320 }).notNull(),
  role: text("role").notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),
  status: text("status").notNull().default("pending"),
  invitedBy: uuid("invited_by").notNull(),
  acceptedBy: uuid("accepted_by").references(() => users.id, { onDelete: "restrict" }),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true })
}, (table) => ({
  workspaceOrganizationFk: foreignKey({
    name: "workspace_invitations_workspace_organization_fk",
    columns: [table.workspaceId, table.organizationId],
    foreignColumns: [workspaces.id, workspaces.organizationId]
  }).onDelete("cascade"),
  inviterMembershipFk: foreignKey({
    name: "workspace_invitations_inviter_membership_fk",
    columns: [table.organizationId, table.invitedBy],
    foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userId]
  }).onDelete("restrict"),
  pendingEmailUnique: uniqueIndex("workspace_invitations_pending_email_unique")
    .on(table.workspaceId, table.normalizedEmail)
    .where(sql`${table.status} = 'pending'`),
  tokenHashUnique: uniqueIndex("workspace_invitations_token_hash_unique").on(table.tokenHash),
  expiryIdx: index("workspace_invitations_expires_at_idx").on(table.expiresAt),
  emailCheck: check(
    "workspace_invitations_normalized_email_check",
    sql`${table.normalizedEmail} = lower(btrim(${table.normalizedEmail})) AND position(' ' in ${table.normalizedEmail}) = 0`
  ),
  roleCheck: check(
    "workspace_invitations_role_check",
    sql`${table.role} IN ('admin', 'editor', 'viewer')`
  ),
  statusCheck: check(
    "workspace_invitations_status_check",
    sql`${table.status} IN ('pending', 'accepted', 'expired', 'revoked')`
  ),
  tokenHashCheck: check(
    "workspace_invitations_token_hash_check",
    sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`
  ),
  expiryCheck: check(
    "workspace_invitations_expiry_check",
    sql`${table.expiresAt} > ${table.createdAt}`
  ),
  acceptedStateCheck: check(
    "workspace_invitations_accepted_state_check",
    sql`(${table.status} = 'accepted' AND ${table.acceptedBy} IS NOT NULL AND ${table.acceptedAt} IS NOT NULL) OR (${table.status} <> 'accepted' AND ${table.acceptedBy} IS NULL AND ${table.acceptedAt} IS NULL)`
  )
}));
