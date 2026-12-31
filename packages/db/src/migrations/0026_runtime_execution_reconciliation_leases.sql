ALTER TABLE executions
    ADD COLUMN runtime_reconciliation_lease_token text,
    ADD COLUMN runtime_reconciliation_lease_until timestamptz;

--> statement-breakpoint

CREATE INDEX executions_runtime_reconciliation_due_idx
    ON executions (runtime_reconciliation_lease_until, started_at)
    WHERE status IN ('pending', 'running') AND runtime_execution_id IS NOT NULL;

--> statement-breakpoint

ALTER TABLE executions
    ADD CONSTRAINT executions_runtime_reconciliation_lease_pair_check
    CHECK (
        (runtime_reconciliation_lease_token IS NULL AND runtime_reconciliation_lease_until IS NULL)
        OR
        (runtime_reconciliation_lease_token IS NOT NULL AND length(btrim(runtime_reconciliation_lease_token)) > 0
         AND runtime_reconciliation_lease_until IS NOT NULL)
    );
