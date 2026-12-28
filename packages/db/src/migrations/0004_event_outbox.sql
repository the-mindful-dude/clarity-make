CREATE TABLE "event_outbox" (
  "id" text PRIMARY KEY NOT NULL,
  "event_type" text NOT NULL,
  "event_version" integer NOT NULL,
  "occurred_at" timestamp with time zone NOT NULL,
  "correlation_id" text NOT NULL,
  "payload" jsonb NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "available_at" timestamp with time zone DEFAULT now() NOT NULL,
  "lease_token" uuid,
  "lease_expires_at" timestamp with time zone,
  "published_at" timestamp with time zone,
  "failure_code" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "event_outbox_dispatch_idx"
  ON "event_outbox" USING btree ("status", "available_at", "created_at");
--> statement-breakpoint
CREATE INDEX "event_outbox_lease_expiry_idx"
  ON "event_outbox" USING btree ("lease_expires_at");
