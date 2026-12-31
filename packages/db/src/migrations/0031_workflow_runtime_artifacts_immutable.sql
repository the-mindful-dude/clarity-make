CREATE OR REPLACE FUNCTION prevent_workflow_runtime_artifact_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'Workflow runtime artifact mappings are immutable'
        USING ERRCODE = '23514';
END;
$$;

--> statement-breakpoint

CREATE TRIGGER workflow_runtime_artifacts_immutable_update
    BEFORE UPDATE ON workflow_runtime_artifacts
    FOR EACH ROW
    EXECUTE FUNCTION prevent_workflow_runtime_artifact_update();
