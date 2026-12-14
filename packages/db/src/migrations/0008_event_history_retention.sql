CREATE TABLE "event_log" (
  "event_id" text PRIMARY KEY NOT NULL,
  "event_type" text NOT NULL,
  "event_version" integer NOT NULL,
  "occurred_at" timestamp with time zone NOT NULL,
  "correlation_id" text NOT NULL,
  "payload" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  "recorded_sequence" bigint NOT NULL,
  CONSTRAINT "event_log_identity_check"
    CHECK (length("event_id") > 0 AND length("event_type") > 0 AND "event_version" > 0 AND length("correlation_id") > 0)
);
CREATE UNIQUE INDEX "event_log_replay_sequence_idx"
  ON "event_log" USING btree ("recorded_sequence");
CREATE TABLE "event_log_retention_state" (
  "id" smallint PRIMARY KEY NOT NULL,
  "retained_from" timestamp with time zone DEFAULT 'epoch'::timestamptz NOT NULL,
  "last_recorded_at" timestamp with time zone DEFAULT 'epoch'::timestamptz NOT NULL,
  "last_recorded_sequence" bigint DEFAULT 0 NOT NULL,
  "retained_from_sequence" bigint DEFAULT 1 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  CONSTRAINT "event_log_retention_state_singleton_check" CHECK ("id" = 1)
);
INSERT INTO "event_log_retention_state" ("id") VALUES (1);

-- Backfill immutable history before enabling the dual-write enqueue path.
-- Legacy ties remain stable via the event ID component of the replay key.
INSERT INTO "event_log" (
  "event_id", "event_type", "event_version", "occurred_at",
  "correlation_id", "payload", "recorded_at", "recorded_sequence"
)
SELECT
  "id", "event_type", "event_version", "occurred_at",
  "correlation_id", "payload", "created_at",
  row_number() OVER (ORDER BY "created_at", "id")
FROM "event_outbox"
ORDER BY "created_at", "id";

UPDATE "event_log_retention_state"
SET
  "last_recorded_at" = COALESCE(
    (SELECT max("recorded_at") FROM "event_log"),
    'epoch'::timestamptz
  ),
  "last_recorded_sequence" = COALESCE(
    (SELECT max("recorded_sequence") FROM "event_log"),
    0
  ),
  "retained_from_sequence" = COALESCE(
    (SELECT min("recorded_sequence") FROM "event_log"),
    COALESCE((SELECT max("recorded_sequence") FROM "event_log"), 0) + 1
  ),
  "updated_at" = clock_timestamp()
WHERE "id" = 1;
