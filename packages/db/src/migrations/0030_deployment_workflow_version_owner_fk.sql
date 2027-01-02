DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM deployed_workflows AS deployment
        LEFT JOIN workflow_versions AS version
          ON version.id = deployment.workflow_version_id
        WHERE deployment.workflow_version_id IS NOT NULL
          AND (version.id IS NULL OR version.workflow_id IS DISTINCT FROM deployment.workflow_id)
    ) THEN
        RAISE EXCEPTION
            'Cannot enforce deployment workflow/version ownership: mismatched deployed_workflows rows exist';
    END IF;
END
$$;

--> statement-breakpoint

CREATE UNIQUE INDEX workflow_versions_workflow_id_id_uidx
    ON workflow_versions (workflow_id, id);

--> statement-breakpoint

ALTER TABLE deployed_workflows
    ADD CONSTRAINT deployed_workflows_workflow_version_owner_fk
    FOREIGN KEY (workflow_id, workflow_version_id)
    REFERENCES workflow_versions (workflow_id, id)
    ON DELETE RESTRICT;
