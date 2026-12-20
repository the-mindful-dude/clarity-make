-- Match the Organization directory keyset predicates and deterministic tie-breakers.
-- Member pages are ordered by created_at ASC, user_id ASC within one Organization.
CREATE INDEX "organization_memberships_directory_cursor_idx"
  ON "organization_memberships" USING btree ("organization_id", "created_at" ASC, "user_id" ASC);
--> statement-breakpoint
-- Invitation pages contain pending rows only and are ordered newest-first with an ID tie-breaker.
CREATE INDEX "organization_invitations_pending_directory_cursor_idx"
  ON "organization_invitations" USING btree ("organization_id", "created_at" DESC, "id" ASC)
  WHERE "status" = 'pending';
