import { sql } from "drizzle-orm";
import { check, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Versioned projection snapshots, fenced by an independent compare-and-set revision. */
export const eventConsumerSnapshots = pgTable("event_consumer_snapshots", {
  consumerId: text("consumer_id").primaryKey(),
  schemaVersion: integer("schema_version").notNull(),
  cursor: text("cursor").notNull(),
  state: jsonb("state").notNull(),
  revision: integer("revision").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`)
}, (table) => ({
  identityCheck: check("event_consumer_snapshots_identity_check",
    sql.raw('length(btrim("consumer_id")) BETWEEN 1 AND 200 AND "schema_version" BETWEEN 1 AND 32767 AND length("cursor") BETWEEN 1 AND 4096')),
  revisionCheck: check("event_consumer_snapshots_revision_check", sql.raw('"revision" >= 1'))
}));
