ALTER TABLE deployed_workflows
    ADD COLUMN workflow_version_id uuid,
    ADD COLUMN runtime_artifact_id uuid;

--> statement-breakpoint

ALTER TABLE deployed_workflows
    ADD CONSTRAINT deployed_workflows_workflow_version_id_workflow_versions_id_fk
        FOREIGN KEY (workflow_version_id)
        REFERENCES workflow_versions(id)
        ON DELETE SET NULL,
    ADD CONSTRAINT deployed_workflows_runtime_artifact_id_workflow_runtime_artifacts_id_fk
        FOREIGN KEY (runtime_artifact_id)
        REFERENCES workflow_runtime_artifacts(id)
        ON DELETE SET NULL,
    ADD CONSTRAINT deployed_workflows_runtime_artifact_pair_check
        CHECK ((workflow_version_id IS NULL) = (runtime_artifact_id IS NULL));
