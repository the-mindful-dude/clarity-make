ALTER TABLE "executions"
    ADD COLUMN "runtime_reconciliation_failure_count" integer DEFAULT 0 NOT NULL;

ALTER TABLE "executions"
    ADD CONSTRAINT "executions_runtime_reconciliation_failure_count_nonnegative_check"
    CHECK ("runtime_reconciliation_failure_count" >= 0);
