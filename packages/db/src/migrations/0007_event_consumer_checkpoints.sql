CREATE TABLE "event_consumer_checkpoints" (
  "consumer_id" text PRIMARY KEY NOT NULL,
  "cursor" text,
  "revision" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "event_consumer_checkpoints_consumer_id_check"
    CHECK (length(btrim("consumer_id")) > 0 AND length("consumer_id") <= 200),
  CONSTRAINT "event_consumer_checkpoints_cursor_check"
    CHECK ("cursor" IS NULL OR length("cursor") BETWEEN 1 AND 2048),
  CONSTRAINT "event_consumer_checkpoints_revision_check"
    CHECK ("revision" >= 0 AND (("revision" = 0 AND "cursor" IS NULL) OR ("revision" > 0 AND "cursor" IS NOT NULL)))
);
