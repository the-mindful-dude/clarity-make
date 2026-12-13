import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, smallint, text, timestamp } from "drizzle-orm/pg-core";

export const eventLog = pgTable("event_log", {
  eventId: text("event_id").primaryKey(),
  eventType: text("event_type").notNull(),
  eventVersion: integer("event_version").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  correlationId: text("correlation_id").notNull(),
  payload: jsonb("payload").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`)
}, (table) => ({
  replayCursorIdx: index("event_log_replay_cursor_idx").on(table.recordedAt, table.eventId),
  identityCheck: check(
    "event_log_identity_check",
    sql.raw('length("event_id") > 0 AND length("event_type") > 0 AND "event_version" > 0 AND length("correlation_id") > 0')
  )
}));

/** Singleton append clock and retention watermark; updates serialize append transactions. */
export const eventLogRetentionState = pgTable("event_log_retention_state", {
  id: smallint("id").primaryKey(),
  retainedFrom: timestamp("retained_from", { withTimezone: true }).notNull().default(sql`'epoch'::timestamptz`),
  lastRecordedAt: timestamp("last_recorded_at", { withTimezone: true }).notNull().default(sql`'epoch'::timestamptz`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`)
}, (table) => ({
  singletonCheck: check("event_log_retention_state_singleton_check", sql.raw('"id" = 1'))
}));
