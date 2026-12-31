ALTER TYPE execution_status ADD VALUE IF NOT EXISTS 'timeout';
--> statement-breakpoint
ALTER TYPE execution_status ADD VALUE IF NOT EXISTS 'cancelled';
