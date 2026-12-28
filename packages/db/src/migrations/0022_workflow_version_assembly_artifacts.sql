ALTER TABLE "workflow_versions"
  ADD COLUMN "artifact_format" text,
  ADD COLUMN "artifact_digest" text,
  ADD COLUMN "artifact_content" jsonb;
--> statement-breakpoint
ALTER TABLE "workflow_versions"
  ADD CONSTRAINT "workflow_versions_artifact_bundle_check"
  CHECK (
    ("artifact_format" IS NULL AND "artifact_digest" IS NULL AND "artifact_content" IS NULL)
    OR
    ("artifact_format" IS NOT NULL
      AND "artifact_digest" IS NOT NULL
      AND "artifact_content" IS NOT NULL
      AND "artifact_format" = 'clarity-assembly-v1'
      AND "artifact_digest" ~ '^sha256:[0-9a-f]{64}$')
  );
