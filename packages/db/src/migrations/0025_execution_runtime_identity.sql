ALTER TABLE executions
    ADD COLUMN runtime_provider_id text,
    ADD COLUMN runtime_instance_id text,
    ADD COLUMN runtime_execution_id text,
    ADD COLUMN runtime_provider_status text;

--> statement-breakpoint

CREATE UNIQUE INDEX executions_runtime_identity_uidx
    ON executions (runtime_provider_id, runtime_instance_id, runtime_execution_id);

--> statement-breakpoint

ALTER TABLE executions
    ADD CONSTRAINT executions_runtime_identity_complete_check
    CHECK (
        (runtime_provider_id IS NULL AND runtime_instance_id IS NULL AND runtime_execution_id IS NULL)
        OR
        (runtime_provider_id IS NOT NULL AND length(btrim(runtime_provider_id)) > 0
         AND runtime_instance_id IS NOT NULL AND length(btrim(runtime_instance_id)) > 0
         AND runtime_execution_id IS NOT NULL AND length(btrim(runtime_execution_id)) > 0)
    );
