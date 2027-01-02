ALTER TABLE "organization_github_installations"
  ADD COLUMN "provider_updated_at" timestamp with time zone NOT NULL DEFAULT now();

--> statement-breakpoint

CREATE TABLE "github_installation_webhook_deliveries" (
  "delivery_id" varchar(36) PRIMARY KEY NOT NULL,
  "installation_id" varchar(32) NOT NULL,
  "action" text NOT NULL,
  "provider_updated_at" timestamp with time zone NOT NULL,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "github_installation_webhook_deliveries_installation_fk"
    FOREIGN KEY ("installation_id") REFERENCES "organization_github_installations"("installation_id") ON DELETE CASCADE,
  CONSTRAINT "github_installation_webhook_deliveries_action_check"
    CHECK ("action" IN ('suspend', 'unsuspend', 'deleted')),
  CONSTRAINT "github_installation_webhook_deliveries_delivery_id_check"
    CHECK ("delivery_id" ~ '^[0-9a-f-]{36}$'),
  CONSTRAINT "github_installation_webhook_deliveries_installation_id_check"
    CHECK ("installation_id" ~ '^[0-9]+$')
);
