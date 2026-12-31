CREATE TABLE "workflow_runtime_artifacts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workflow_version_id" uuid NOT NULL,
  "provider_id" text NOT NULL,
  "canonical_digest" text NOT NULL,
  "artifact_format" text NOT NULL,
  "artifact_id" text NOT NULL,
  "artifact_revision" text NOT NULL,
  "artifact_digest" text,
  "metadata" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workflow_runtime_artifacts_identity_check"
    CHECK (
      length(btrim("provider_id")) BETWEEN 1 AND 100
      AND length(btrim("canonical_digest")) = 71
      AND "canonical_digest" ~ '^sha256:[0-9a-f]{64}$'
      AND length(btrim("artifact_format")) BETWEEN 1 AND 100
      AND length(btrim("artifact_id")) BETWEEN 1 AND 512
      AND length(btrim("artifact_revision")) BETWEEN 1 AND 256
      AND ("artifact_digest" IS NULL OR length("artifact_digest") <= 512)
    )
);
--> statement-breakpoint
ALTER TABLE "workflow_runtime_artifacts"
  ADD CONSTRAINT "workflow_runtime_artifacts_workflow_version_id_workflow_versions_id_fk"
  FOREIGN KEY ("workflow_version_id") REFERENCES "workflow_versions"("id")
  ON DELETE CASCADE;
--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_runtime_artifacts_identity_uidx"
  ON "workflow_runtime_artifacts" ("workflow_version_id", "provider_id", "canonical_digest");
--> statement-breakpoint
CREATE INDEX "workflow_runtime_artifacts_provider_idx"
  ON "workflow_runtime_artifacts" ("provider_id", "artifact_id");
