import { sql } from "drizzle-orm";
import { check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Durable replay position for one independently managed event consumer.
 *
 * Projection changes and checkpoint advancement must share one database transaction.
 */
export const eventConsumerCheckpoints = pgTable("event_consumer_checkpoints", {
  consumerId: text("consumer_id").primaryKey(),
  cursor: text("cursor"),
  revision: integer("revision").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  consumerIdCheck: check(
    "event_consumer_checkpoints_consumer_id_check",
    sql.raw('length(btrim("consumer_id")) > 0 AND length("consumer_id") <= 200')
  ),
  cursorCheck: check(
    "event_consumer_checkpoints_cursor_check",
    sql.raw('"cursor" IS NULL OR length("cursor") BETWEEN 1 AND 2048')
  ),
  revisionCheck: check(
    "event_consumer_checkpoints_revision_check",
    sql.raw('"revision" >= 0 AND (("revision" = 0 AND "cursor" IS NULL) OR ("revision" > 0 AND "cursor" IS NOT NULL))')
  )
}));
