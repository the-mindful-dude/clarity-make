-- FND-022: guarantee strict service ordering when worker claims occur within one clock tick.
CREATE SEQUENCE "invitation_delivery_tenant_fairness_order_seq" AS bigint;
--> statement-breakpoint
ALTER TABLE "invitation_delivery_tenant_fairness"
  ADD COLUMN "last_claimed_order" bigint;
--> statement-breakpoint
WITH "ordered" AS (
  SELECT "tenant_id", nextval('"invitation_delivery_tenant_fairness_order_seq"') AS "service_order"
  FROM "invitation_delivery_tenant_fairness"
  WHERE "last_claimed_at" IS NOT NULL
  ORDER BY "last_claimed_at" ASC, "tenant_id" ASC
)
UPDATE "invitation_delivery_tenant_fairness" AS "scheduler"
SET "last_claimed_order" = "ordered"."service_order"
FROM "ordered"
WHERE "scheduler"."tenant_id" = "ordered"."tenant_id";
--> statement-breakpoint
DROP INDEX "invitation_delivery_tenant_fairness_turn_idx";
--> statement-breakpoint
CREATE INDEX "invitation_delivery_tenant_fairness_turn_idx"
  ON "invitation_delivery_tenant_fairness" USING btree ("last_claimed_order", "tenant_id");
