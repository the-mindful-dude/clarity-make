import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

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
  publishedCursorIdx: index("event_outbox_published_cursor_idx")
    .on(table.publishedAt, table.id),
  leaseExpiryIdx: index("event_outbox_lease_expiry_idx")
    .on(table.leaseExpiresAt),
  eventIdentityCheck: check(
    "event_outbox_event_identity_check",
    sql.raw('length("id") > 0 AND length("event_type") > 0 AND "event_version" > 0 AND length("correlation_id") > 0')
  ),
  statusCheck: check(
    "event_outbox_status_check",
    sql.raw('"status" IN (\'pending\', \'processing\', \'published\', \'failed\')')
  ),
  attemptsCheck: check("event_outbox_attempts_check", sql.raw('"attempts" >= 0')),
  leaseStateCheck: check(
    "event_outbox_lease_state_check",
    sql.raw('(("status" = \'processing\' AND "lease_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL) OR ("status" <> \'processing\' AND "lease_token" IS NULL AND "lease_expires_at" IS NULL))')
  ),
  publishedStateCheck: check(
    "event_outbox_published_state_check",
    sql.raw('(("status" = \'published\' AND "published_at" IS NOT NULL) OR ("status" <> \'published\' AND "published_at" IS NULL))')
  ),
  failedStateCheck: check(
    "event_outbox_failed_state_check",
    sql.raw('("status" <> \'failed\' OR ("failure_code" IS NOT NULL AND length("failure_code") > 0))')
  )
}));
