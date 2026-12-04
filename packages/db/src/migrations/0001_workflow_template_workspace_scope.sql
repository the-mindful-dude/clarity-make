ALTER TABLE "workflow_templates"
  ADD COLUMN IF NOT EXISTS "workflow_id" uuid,
  ADD COLUMN IF NOT EXISTS "is_workspace_scoped" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "workspace_ids" uuid[] NOT NULL DEFAULT '{}';
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'workflow_templates_workflow_id_workflows_id_fk'
  ) THEN
    ALTER TABLE "workflow_templates"
      ADD CONSTRAINT "workflow_templates_workflow_id_workflows_id_fk"
      FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE;
  END IF;
END $;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "workflow_templates_workflow_id_unique"
  ON "workflow_templates" ("workflow_id");
