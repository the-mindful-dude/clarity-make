-- Optimize bounded expiry scans: the maintenance query filters pending rows,
-- orders by expiry then ID, and removes terminal rows from this partial index.
DROP INDEX IF EXISTS "organization_invitations_expires_at_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "workspace_invitations_expires_at_idx";
--> statement-breakpoint
CREATE INDEX "organization_invitations_pending_expiry_idx"
  ON "organization_invitations" USING btree ("expires_at", "id")
  WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "workspace_invitations_pending_expiry_idx"
  ON "workspace_invitations" USING btree ("expires_at", "id")
  WHERE "status" = 'pending';
