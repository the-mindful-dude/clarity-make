-- FND-022: durable tenant service order across invitation-delivery worker batches.
CREATE TABLE "invitation_delivery_tenant_fairness" (
  "tenant_id" uuid PRIMARY KEY NOT NULL,
  "last_claimed_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "invitation_delivery_tenant_fairness_turn_idx"
  ON "invitation_delivery_tenant_fairness" USING btree ("last_claimed_at", "tenant_id");
--> statement-breakpoint
COMMENT ON TABLE "invitation_delivery_tenant_fairness" IS
  'Persistent round-robin service position for eligible invitation delivery tenants. Scheduling metadata only.';
