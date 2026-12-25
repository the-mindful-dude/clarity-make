-- Preserve invitation attribution independently of current Organization membership.
-- Inviter identity remains referentially valid even after the inviter leaves the Organization.
ALTER TABLE "organization_invitations"
  DROP CONSTRAINT "organization_invitations_inviter_membership_fk",
  ADD CONSTRAINT "organization_invitations_invited_by_users_id_fk"
    FOREIGN KEY ("invited_by") REFERENCES "auth"."users"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE "workspace_invitations"
  DROP CONSTRAINT "workspace_invitations_inviter_membership_fk",
  ADD CONSTRAINT "workspace_invitations_invited_by_users_id_fk"
    FOREIGN KEY ("invited_by") REFERENCES "auth"."users"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION;
