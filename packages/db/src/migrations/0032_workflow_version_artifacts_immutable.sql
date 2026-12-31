CREATE OR REPLACE FUNCTION prevent_workflow_version_artifact_replacement()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.artifact_digest IS NOT NULL
       AND (
           NEW.workflow_id IS DISTINCT FROM OLD.workflow_id
           OR NEW.version_number IS DISTINCT FROM OLD.version_number
           OR NEW.nodes IS DISTINCT FROM OLD.nodes
           OR NEW.edges IS DISTINCT FROM OLD.edges
           OR NEW.artifact_format IS DISTINCT FROM OLD.artifact_format
           OR NEW.artifact_digest IS DISTINCT FROM OLD.artifact_digest
           OR NEW.artifact_content IS DISTINCT FROM OLD.artifact_content
       )
    THEN
        RAISE EXCEPTION
            'Compiled workflow version artifacts are immutable once persisted'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

--> statement-breakpoint

CREATE TRIGGER workflow_versions_artifact_immutable_update
    BEFORE UPDATE ON workflow_versions
    FOR EACH ROW
    EXECUTE FUNCTION prevent_workflow_version_artifact_replacement();
