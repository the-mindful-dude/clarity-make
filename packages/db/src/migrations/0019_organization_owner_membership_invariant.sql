-- Every surviving Organization must retain an Owner membership.
-- The partial unique index already enforces at most one Owner; this deferred
-- constraint trigger enforces at least one after all transaction writes settle.
CREATE FUNCTION enforce_organization_owner_membership()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  target_organization_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'organizations' THEN
    target_organization_id := NEW."id";
  ELSIF TG_OP = 'DELETE' THEN
    target_organization_id := OLD."organization_id";
  ELSE
    target_organization_id := NEW."organization_id";
  END IF;

  -- Organization deletion cascades membership rows; no surviving tenant
  -- requires an Owner after its parent has been removed.
  IF EXISTS (
    SELECT 1 FROM "organizations" WHERE "id" = target_organization_id
  ) AND NOT EXISTS (
    SELECT 1 FROM "organization_memberships"
    WHERE "organization_id" = target_organization_id AND "role" = 'owner'
  ) THEN
    RAISE EXCEPTION 'Organization % must retain an Owner membership', target_organization_id
      USING ERRCODE = '23514', CONSTRAINT = 'organization_memberships_owner_required';
  END IF;

  -- Trigger records have table-specific fields. Keep membership-only OLD/NEW
  -- references inside this branch so Organization INSERT events never access
  -- a nonexistent organization_id field on OLD.
  IF TG_TABLE_NAME = 'organization_memberships' THEN
    IF TG_OP = 'UPDATE'
      AND OLD."organization_id" IS DISTINCT FROM NEW."organization_id"
      AND EXISTS (SELECT 1 FROM "organizations" WHERE "id" = OLD."organization_id")
      AND NOT EXISTS (
        SELECT 1 FROM "organization_memberships"
        WHERE "organization_id" = OLD."organization_id" AND "role" = 'owner'
      ) THEN
      RAISE EXCEPTION 'Organization % must retain an Owner membership', OLD."organization_id"
        USING ERRCODE = '23514', CONSTRAINT = 'organization_memberships_owner_required';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "organization_memberships_owner_required"
AFTER INSERT OR UPDATE OR DELETE ON "organization_memberships"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION enforce_organization_owner_membership();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "organizations_owner_required"
AFTER INSERT ON "organizations"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION enforce_organization_owner_membership();
