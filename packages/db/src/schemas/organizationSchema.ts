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
import { users } from "./authSchema.js";

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 255 }).notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  isPersonal: boolean("is_personal").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  createdByIdx: index("organizations_created_by_idx").on(table.createdBy),
  personalOwnerUnique: uniqueIndex("organizations_personal_owner_unique")
    .on(table.createdBy)
    .where(sql`${table.isPersonal} = true`),
  nameCheck: check("organizations_name_check", sql`length(btrim(${table.name})) > 0`)
}));

/**
 * Provider-synchronized, non-secret identity projection used by Organization
 * directories. Email is returned only to Organization Owners and Admins.
 */
export const organizationUserProfiles = pgTable("organization_user_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  email: varchar("email", { length: 320 }),
  emailVerified: boolean("email_verified").notNull().default(false),
  displayName: varchar("display_name", { length: 160 }),
  avatarUrl: text("avatar_url"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  emailIdx: index("organization_user_profiles_email_idx").on(table.email),
  verifiedEmailCheck: check(
    "organization_user_profiles_verified_email_check",
    sql`${table.emailVerified} = false OR ${table.email} IS NOT NULL`
  )
}));

export const organizationMemberships = pgTable("organization_memberships", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  organizationUserUnique: uniqueIndex("organization_memberships_organization_user_unique")
    .on(table.organizationId, table.userId),
  ownerUnique: uniqueIndex("organization_memberships_one_owner_per_organization_unique")
    .on(table.organizationId)
    .where(sql`${table.role} = 'owner'`),
  roleCheck: check(
    "organization_memberships_role_check",
    sql`${table.role} IN ('owner', 'admin', 'member')`
  ),
  organizationUserIdx: index("organization_memberships_user_organization_idx")
    .on(table.userId, table.organizationId),
  directoryCursorIdx: index("organization_memberships_directory_cursor_idx")
    .on(table.organizationId, table.createdAt, table.userId)
}));

export const organizationInvitations = pgTable("organization_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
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
  inviterMembershipFk: foreignKey({
    name: "organization_invitations_inviter_membership_fk",
    columns: [table.organizationId, table.invitedBy],
    foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userId]
  }).onDelete("restrict"),
  pendingEmailUnique: uniqueIndex("organization_invitations_pending_email_unique")
    .on(table.organizationId, table.normalizedEmail)
    .where(sql`${table.status} = 'pending'`),
  tokenHashUnique: uniqueIndex("organization_invitations_token_hash_unique").on(table.tokenHash),
  expiryIdx: index("organization_invitations_expires_at_idx").on(table.expiresAt),
  pendingDirectoryCursorIdx: index("organization_invitations_pending_directory_cursor_idx")
    .on(table.organizationId, table.createdAt.desc(), table.id)
    .where(sql`${table.status} = 'pending'`),
  emailCheck: check(
    "organization_invitations_normalized_email_check",
    sql`${table.normalizedEmail} = lower(btrim(${table.normalizedEmail})) AND position(' ' in ${table.normalizedEmail}) = 0`
  ),
  roleCheck: check("organization_invitations_role_check", sql`${table.role} IN ('admin', 'member')`),
  statusCheck: check(
    "organization_invitations_status_check",
    sql`${table.status} IN ('pending', 'accepted', 'expired', 'revoked')`
  ),
  tokenHashCheck: check(
    "organization_invitations_token_hash_check",
    sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`
  ),
  expiryCheck: check(
    "organization_invitations_expiry_check",
    sql`${table.expiresAt} > ${table.createdAt}`
  ),
  acceptedStateCheck: check(
    "organization_invitations_accepted_state_check",
    sql`(${table.status} = 'accepted' AND ${table.acceptedBy} IS NOT NULL AND ${table.acceptedAt} IS NOT NULL) OR (${table.status} <> 'accepted' AND ${table.acceptedBy} IS NULL AND ${table.acceptedAt} IS NULL)`
  )
}));
