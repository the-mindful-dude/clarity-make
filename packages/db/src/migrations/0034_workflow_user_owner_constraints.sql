DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM executions AS execution
        JOIN workflows AS workflow ON workflow.id = execution.workflow_id
        WHERE execution.user_id IS DISTINCT FROM workflow.user_id
    ) THEN
        RAISE EXCEPTION 'Cannot enforce execution workflow-user ownership: existing executions have a different user from their workflow';
    END IF;

    IF EXISTS (
        SELECT 1 FROM deployed_workflows AS deployment
        JOIN workflows AS workflow ON workflow.id = deployment.workflow_id
        WHERE deployment.user_id IS DISTINCT FROM workflow.user_id
    ) THEN
        RAISE EXCEPTION 'Cannot enforce deployment workflow-user ownership: existing deployments have a different user from their workflow';
    END IF;
END;
$$;

--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "workflows_id_user_id_uidx"
    ON "workflows" ("id", "user_id");

--> statement-breakpoint

ALTER TABLE "executions"
    ADD CONSTRAINT "executions_workflow_user_owner_fk"
    FOREIGN KEY ("workflow_id", "user_id")
    REFERENCES "workflows" ("id", "user_id")
    ON DELETE RESTRICT
    ON UPDATE NO ACTION;

--> statement-breakpoint

ALTER TABLE "deployed_workflows"
    ADD CONSTRAINT "deployed_workflows_workflow_user_owner_fk"
    FOREIGN KEY ("workflow_id", "user_id")
    REFERENCES "workflows" ("id", "user_id")
    ON DELETE RESTRICT
    ON UPDATE NO ACTION;
