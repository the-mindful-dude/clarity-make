import { sql } from "drizzle-orm";
import { index, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";

/** Persistent service position for tenants with eligible invitation delivery work. */
export const invitationDeliveryTenantFairness = pgTable("invitation_delivery_tenant_fairness", {
  tenantId: uuid("tenant_id").primaryKey(),
  lastClaimedAt: timestamp("last_claimed_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`)
}, (table) => ({
  turnIdx: index("invitation_delivery_tenant_fairness_turn_idx").on(table.lastClaimedAt, table.tenantId)
}));
