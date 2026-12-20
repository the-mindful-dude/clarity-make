import { sql } from "drizzle-orm";
import { check, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
export const eventConsumerRebuilds=pgTable("event_consumer_rebuilds",{
 consumerId:text("consumer_id").primaryKey(),status:text("status").notNull(),leaseToken:uuid("lease_token"),
 leaseExpiresAt:timestamp("lease_expires_at",{withTimezone:true}),startedAt:timestamp("started_at",{withTimezone:true}).notNull().default(sql`clock_timestamp()`),
 completedAt:timestamp("completed_at",{withTimezone:true}),lastCursor:text("last_cursor"),
 batchesProcessed:integer("batches_processed").notNull().default(0),eventsProcessed:integer("events_processed").notNull().default(0),
 lastErrorCode:text("last_error_code"),revision:integer("revision").notNull().default(1),
 updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().default(sql`clock_timestamp()`)
},table=>({
 identityCheck:check("event_consumer_rebuilds_identity_check",sql.raw('length(btrim("consumer_id")) BETWEEN 1 AND 200 AND ("last_cursor" IS NULL OR length("last_cursor") BETWEEN 1 AND 4096)')),
 statusCheck:check("event_consumer_rebuilds_status_check",sql.raw('"status" IN (\'running\', \'completed\', \'failed\')')),
 leaseCheck:check("event_consumer_rebuilds_lease_check",sql.raw('(("status" = \'running\' AND "lease_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL AND "completed_at" IS NULL) OR ("status" <> \'running\' AND "lease_token" IS NULL AND "lease_expires_at" IS NULL))')),
 countersCheck:check("event_consumer_rebuilds_counters_check",sql.raw('"batches_processed" >= 0 AND "events_processed" >= 0 AND "revision" >= 1')),
 completedCheck:check("event_consumer_rebuilds_completed_check",sql.raw('(("status" = \'completed\') = ("completed_at" IS NOT NULL)'))
}));
