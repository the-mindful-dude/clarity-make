ALTER TABLE executions
    ADD COLUMN runtime_cleanup_required boolean NOT NULL DEFAULT false;

--> statement-breakpoint

CREATE INDEX executions_runtime_cleanup_due_idx
    ON executions (runtime_reconciliation_lease_until, started_at)
    WHERE status = 'cancelled'
      AND runtime_cleanup_required = true
      AND runtime_execution_id IS NOT NULL;
