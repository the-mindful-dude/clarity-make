ALTER TABLE executions
    ADD COLUMN runtime_cleanup_required boolean NOT NULL DEFAULT false;

--> statement-breakpoint

CREATE INDEX executions_runtime_cleanup_due_idx
    ON executions (runtime_reconciliation_lease_until, started_at)
    WHERE runtime_execution_id IS NOT NULL
      AND (status IN ('pending', 'running') OR runtime_cleanup_required = true);
