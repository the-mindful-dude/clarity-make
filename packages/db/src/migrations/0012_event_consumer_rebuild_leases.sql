CREATE TABLE "event_consumer_rebuilds" (
 "consumer_id" text PRIMARY KEY NOT NULL, "status" text NOT NULL, "lease_token" uuid,
 "lease_expires_at" timestamp with time zone, "started_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 "completed_at" timestamp with time zone, "last_cursor" text, "batches_processed" integer DEFAULT 0 NOT NULL,
 "events_processed" integer DEFAULT 0 NOT NULL, "last_error_code" text, "revision" integer DEFAULT 1 NOT NULL,
 "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 CONSTRAINT "event_consumer_rebuilds_identity_check" CHECK (length(btrim("consumer_id")) BETWEEN 1 AND 200 AND ("last_cursor" IS NULL OR length("last_cursor") BETWEEN 1 AND 4096)),
 CONSTRAINT "event_consumer_rebuilds_status_check" CHECK ("status" IN ('running', 'completed', 'failed')),
 CONSTRAINT "event_consumer_rebuilds_lease_check" CHECK (("status" = 'running' AND "lease_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL AND "completed_at" IS NULL) OR ("status" <> 'running' AND "lease_token" IS NULL AND "lease_expires_at" IS NULL)),
 CONSTRAINT "event_consumer_rebuilds_counters_check" CHECK ("batches_processed" >= 0 AND "events_processed" >= 0 AND "revision" >= 1),
 CONSTRAINT "event_consumer_rebuilds_completed_check" CHECK (("status" = 'completed') = ("completed_at" IS NOT NULL))
);
