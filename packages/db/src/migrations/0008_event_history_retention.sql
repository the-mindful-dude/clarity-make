CREATE TABLE "event_log" (
  "event_id" text PRIMARY KEY NOT NULL,
  "event_type" text NOT NULL,
  "event_version" integer NOT NULL,
  "occurred_at" timestamp with time zone NOT NULL,
  "correlation_id" text NOT NULL,
  "payload" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  CONSTRAINT "event_log_identity_check"
    CHECK (length("event_id") > 0 AND length("event_type") > 0 AND "event_version" > 0 AND length("correlation_id") > 0)
);
CREATE INDEX "event_log_replay_cursor_idx"
  ON "event_log" USING btree ("recorded_at", "event_id");
CREATE TABLE "event_log_retention_state" (
  "id" smallint PRIMARY KEY NOT NULL,
  "retained_from" timestamp with time zone DEFAULT 'epoch'::timestamptz NOT NULL,
  "last_recorded_at" timestamp with time zone DEFAULT 'epoch'::timestamptz NOT NULL,
  "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  CONSTRAINT "event_log_retention_state_singleton_check" CHECK ("id" = 1)
);
INSERT INTO "event_log_retention_state" ("id") VALUES (1);

-- Backfill immutable history before enabling the dual-write enqueue path.
-- Row-number microseconds make the replay key unique when created_at values tie.
WITH "ordered_outbox" AS (
  SELECT
    "id", "event_type", "event_version", "occurred_at", "correlation_id", "payload",
    "created_at" + (
      (row_number() OVER (ORDER BY "created_at", "id") - 1)::double precision
      * interval '1 microsecond'
    ) AS "recorded_at"
  FROM "event_outbox"
)
INSERT INTO "event_log" (
  "event_id", "event_type", "event_version", "occurred_at",
  "correlation_id", "payload", "recorded_at"
)
SELECT
  "id", "event_type", "event_version", "occurred_at",
  "correlation_id", "payload", "recorded_at"
FROM "ordered_outbox"
ORDER BY "recorded_at", "id";

UPDATE "event_log_retention_state"
SET
  "last_recorded_at" = COALESCE(
    (SELECT max("recorded_at") FROM "event_log"),
    'epoch'::timestamptz
  ),
  "updated_at" = clock_timestamp()
WHERE "id" = 1;
