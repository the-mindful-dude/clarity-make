import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Durable, provider-neutral event delivery records.
 *
 * Lease fields are managed by the core outbox adapter; consumers must remain
 * idempotent because delivery is at-least-once rather than exactly-once.
 */
export const eventOutbox = pgTable("event_outbox", {
  id: text("id").primaryKey(),
  eventType: text("event_type").notNull(),
  eventVersion: integer("event_version").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  correlationId: text("correlation_id").notNull(),
  payload: jsonb("payload").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
  leaseToken: uuid("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  failureCode: text("failure_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  dispatchIdx: index("event_outbox_dispatch_idx")
    .on(table.status, table.availableAt, table.createdAt),
  leaseExpiryIdx: index("event_outbox_lease_expiry_idx")
    .on(table.leaseExpiresAt)
}));
