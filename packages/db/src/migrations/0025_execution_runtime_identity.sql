ALTER TABLE executions
    ADD COLUMN runtime_provider_id text,
    ADD COLUMN runtime_instance_id text,
    ADD COLUMN runtime_execution_id text,
    ADD COLUMN runtime_provider_status text;

--> statement-breakpoint

CREATE UNIQUE INDEX executions_runtime_identity_uidx
    ON executions (runtime_provider_id, runtime_instance_id, runtime_execution_id)
    WHERE runtime_execution_id IS NOT NULL;
