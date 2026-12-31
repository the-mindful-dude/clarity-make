DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM deployed_workflows AS deployment
        WHERE deployment.runtime_artifact_id IS NOT NULL
          AND NOT EXISTS (
              SELECT 1
              FROM workflow_runtime_artifacts AS artifact
              WHERE artifact.id = deployment.runtime_artifact_id
                AND artifact.workflow_version_id = deployment.workflow_version_id
          )
    ) THEN
        RAISE EXCEPTION
            'Cannot enforce deployment artifact/version provenance: mismatched deployed_workflows rows exist';
    END IF;
END
$$;

--> statement-breakpoint

CREATE UNIQUE INDEX workflow_runtime_artifacts_id_version_uidx
    ON workflow_runtime_artifacts (id, workflow_version_id);

--> statement-breakpoint

ALTER TABLE deployed_workflows
    ADD CONSTRAINT deployed_workflows_runtime_artifact_version_fk
    FOREIGN KEY (runtime_artifact_id, workflow_version_id)
    REFERENCES workflow_runtime_artifacts (id, workflow_version_id)
    ON DELETE RESTRICT;
