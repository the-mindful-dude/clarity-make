DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM executions AS execution
        JOIN workflow_versions AS version
          ON version.id = execution.workflow_version_id
        WHERE execution.workflow_version_id IS NOT NULL
          AND execution.workflow_id IS DISTINCT FROM version.workflow_id
    ) THEN
        RAISE EXCEPTION
            'Cannot enforce execution workflow-version ownership: existing executions reference another workflow''s version';
    END IF;
END;
$$;

--> statement-breakpoint

ALTER TABLE "executions"
    DROP CONSTRAINT IF EXISTS "executions_workflow_version_id_workflow_versions_id_fk";

--> statement-breakpoint

ALTER TABLE "executions"
    ADD CONSTRAINT "executions_workflow_version_owner_fk"
    FOREIGN KEY ("workflow_id", "workflow_version_id")
    REFERENCES "workflow_versions" ("workflow_id", "id")
    ON DELETE RESTRICT
    ON UPDATE NO ACTION;
