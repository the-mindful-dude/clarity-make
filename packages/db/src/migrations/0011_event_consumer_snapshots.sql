CREATE TABLE "event_consumer_snapshots" (
  "consumer_id" text PRIMARY KEY NOT NULL,
  "schema_version" integer NOT NULL,
  "cursor" text NOT NULL,
  "state" jsonb NOT NULL,
  "revision" integer DEFAULT 1 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  CONSTRAINT "event_consumer_snapshots_identity_check"
    CHECK (length(btrim("consumer_id")) BETWEEN 1 AND 200
      AND "schema_version" BETWEEN 1 AND 32767
      AND length("cursor") BETWEEN 1 AND 4096),
  CONSTRAINT "event_consumer_snapshots_revision_check" CHECK ("revision" >= 1)
);
