-- FND-022: durable, encrypted and lease-fenced invitation delivery intents.
-- Recipient address and bearer token exist only inside authenticated ciphertext.
CREATE TABLE "invitation_delivery_intents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL,
  "resource_type" text NOT NULL,
  "resource_id" uuid NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "encrypted_payload" jsonb NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "available_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  "lease_token" uuid,
  "lease_expires_at" timestamp with time zone,
  "last_error_code" varchar(96),
  "delivered_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  CONSTRAINT "invitation_delivery_resource_type_check" CHECK ("resource_type" IN ('organization', 'workspace')),
  CONSTRAINT "invitation_delivery_status_check" CHECK ("status" IN ('pending', 'leased', 'delivered', 'failed', 'cancelled', 'expired')),
  CONSTRAINT "invitation_delivery_attempts_check" CHECK ("attempts" >= 0),
  CONSTRAINT "invitation_delivery_expiry_check" CHECK ("expires_at" > "created_at"),
  CONSTRAINT "invitation_delivery_lease_check" CHECK (
    ("status" = 'leased' AND "lease_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL)
    OR ("status" <> 'leased' AND "lease_token" IS NULL AND "lease_expires_at" IS NULL)
  ),
  CONSTRAINT "invitation_delivery_delivered_check" CHECK (("status" = 'delivered') = ("delivered_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_delivery_resource_unique"
  ON "invitation_delivery_intents" USING btree ("resource_type", "resource_id");
--> statement-breakpoint
CREATE INDEX "invitation_delivery_pending_idx"
  ON "invitation_delivery_intents" USING btree ("available_at", "created_at", "id")
  WHERE "status" IN ('pending', 'leased');
--> statement-breakpoint
CREATE INDEX "invitation_delivery_tenant_idx"
  ON "invitation_delivery_intents" USING btree ("tenant_id", "created_at");
--> statement-breakpoint
COMMENT ON TABLE "invitation_delivery_intents" IS
  'Encrypted, expiring, lease-fenced invitation delivery work. encrypted_payload must never contain plaintext.';
