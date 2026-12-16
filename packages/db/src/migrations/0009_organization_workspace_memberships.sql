-- FND-022: establish explicit Organization and Workspace membership boundaries.
-- Abort before changing data when legacy ownership is ambiguous. The old schema
-- has no membership records with which to recover cross-owner workflow shares.
DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "workspaces" AS "workspace"
    LEFT JOIN "auth"."users" AS "user"
      ON "user"."id" = "workspace"."user_id"
    WHERE "user"."id" IS NULL
  ) THEN
    RAISE EXCEPTION
      'FND-022 migration stopped: a legacy Workspace owner does not exist in auth.users';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "workflows" AS "workflow"
    INNER JOIN "workspaces" AS "workspace"
      ON "workspace"."id" = "workflow"."workspace_id"
    WHERE "workflow"."user_id" <> "workspace"."user_id"
  ) THEN
    RAISE EXCEPTION
      'FND-022 migration stopped: a Workflow owner differs from its Workspace owner; review legacy sharing before migration';
  END IF;
END
$preflight$;

CREATE TABLE "organizations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar(255) NOT NULL,
  "created_by" uuid NOT NULL,
  "is_personal" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "organizations_name_check" CHECK (length(btrim("name")) > 0),
  CONSTRAINT "organizations_created_by_users_id_fk"
    FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION
);
--> statement-breakpoint
CREATE INDEX "organizations_created_by_idx"
  ON "organizations" USING btree ("created_by");
--> statement-breakpoint
CREATE UNIQUE INDEX "organizations_personal_owner_unique"
  ON "organizations" USING btree ("created_by") WHERE "is_personal" = true;
--> statement-breakpoint
CREATE TABLE "organization_memberships" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "role" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "organization_memberships_role_check"
    CHECK ("role" IN ('owner', 'admin', 'member')),
  CONSTRAINT "organization_memberships_organization_id_organizations_id_fk"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "organization_memberships_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id")
    ON DELETE CASCADE ON UPDATE NO ACTION
);
--> statement-breakpoint
CREATE UNIQUE INDEX "organization_memberships_organization_user_unique"
  ON "organization_memberships" USING btree ("organization_id", "user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "organization_memberships_one_owner_per_organization_unique"
  ON "organization_memberships" USING btree ("organization_id")
  WHERE "role" = 'owner';
--> statement-breakpoint
CREATE INDEX "organization_memberships_user_organization_idx"
  ON "organization_memberships" USING btree ("user_id", "organization_id");
--> statement-breakpoint
-- Create one Personal Organization for each legacy user who owns a Workspace
-- or Workflow. The temporary mapping keeps all following backfills consistent.
CREATE TEMP TABLE "_fnd022_legacy_organization_map" ON COMMIT DROP AS
SELECT
  "legacy_users"."user_id",
  gen_random_uuid() AS "organization_id"
FROM (
  SELECT "user_id" FROM "workspaces"
  UNION
  SELECT "user_id" FROM "workflows"
) AS "legacy_users";
--> statement-breakpoint
INSERT INTO "organizations" ("id", "name", "created_by", "is_personal")
SELECT "organization_id", 'Personal organization', "user_id", true
FROM "_fnd022_legacy_organization_map";
--> statement-breakpoint
INSERT INTO "organization_memberships" ("organization_id", "user_id", "role")
SELECT "organization_id", "user_id", 'owner'
FROM "_fnd022_legacy_organization_map";
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "organization_id" uuid;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "is_personal" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "workspaces" AS "workspace"
SET "organization_id" = "legacy"."organization_id"
FROM "_fnd022_legacy_organization_map" AS "legacy"
WHERE "legacy"."user_id" = "workspace"."user_id";
--> statement-breakpoint
-- Legacy workflows without a Workspace receive one dedicated Personal
-- Workspace per owner; existing named Workspaces remain unchanged.
CREATE TEMP TABLE "_fnd022_personal_workspace_map" ON COMMIT DROP AS
SELECT
  "legacy"."user_id",
  "legacy"."organization_id",
  gen_random_uuid() AS "workspace_id"
FROM "_fnd022_legacy_organization_map" AS "legacy"
WHERE EXISTS (
  SELECT 1 FROM "workflows" AS "workflow"
  WHERE "workflow"."user_id" = "legacy"."user_id"
    AND "workflow"."workspace_id" IS NULL
);
--> statement-breakpoint
INSERT INTO "workspaces" (
  "id", "organization_id", "is_personal", "name", "description", "user_id", "created_at", "updated_at"
)
SELECT
  "personal"."workspace_id",
  "personal"."organization_id",
  true,
  'Personal',
  'Personal workspace created during the Organization and Workspace access migration.',
  "personal"."user_id",
  now(),
  now()
FROM "_fnd022_personal_workspace_map" AS "personal";
--> statement-breakpoint
UPDATE "workflows" AS "workflow"
SET "workspace_id" = "personal"."workspace_id"
FROM "_fnd022_personal_workspace_map" AS "personal"
WHERE "workflow"."user_id" = "personal"."user_id"
  AND "workflow"."workspace_id" IS NULL;
--> statement-breakpoint
DO $backfill_validation$
BEGIN
  IF EXISTS (SELECT 1 FROM "workspaces" WHERE "organization_id" IS NULL) THEN
    RAISE EXCEPTION 'FND-022 backfill failed: one or more Workspaces have no Organization';
  END IF;
  IF EXISTS (SELECT 1 FROM "workflows" WHERE "workspace_id" IS NULL) THEN
    RAISE EXCEPTION 'FND-022 backfill failed: one or more Workflows have no Workspace';
  END IF;
END
$backfill_validation$;
--> statement-breakpoint
ALTER TABLE "workspaces"
  ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspaces"
  ADD CONSTRAINT "workspaces_organization_id_organizations_id_fk"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION,
  ADD CONSTRAINT "workspaces_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION;
--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_id_organization_id_unique"
  ON "workspaces" USING btree ("id", "organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_one_personal_per_organization_unique"
  ON "workspaces" USING btree ("organization_id") WHERE "is_personal" = true;
--> statement-breakpoint
CREATE INDEX "workspaces_organization_id_idx"
  ON "workspaces" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "workspaces_user_id_idx"
  ON "workspaces" USING btree ("user_id");
--> statement-breakpoint
ALTER TABLE "workspaces"
  ADD CONSTRAINT "workspaces_name_check" CHECK (length(btrim("name")) > 0);
--> statement-breakpoint
CREATE TABLE "workspace_memberships" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "organization_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "role" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workspace_memberships_role_check"
    CHECK ("role" IN ('admin', 'editor', 'viewer')),
  CONSTRAINT "workspace_memberships_workspace_organization_fk"
    FOREIGN KEY ("workspace_id", "organization_id")
    REFERENCES "workspaces"("id", "organization_id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "workspace_memberships_organization_membership_fk"
    FOREIGN KEY ("organization_id", "user_id")
    REFERENCES "organization_memberships"("organization_id", "user_id")
    ON DELETE CASCADE ON UPDATE NO ACTION
);
--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_memberships_workspace_user_unique"
  ON "workspace_memberships" USING btree ("workspace_id", "user_id");
--> statement-breakpoint
CREATE INDEX "workspace_memberships_user_workspace_idx"
  ON "workspace_memberships" USING btree ("user_id", "workspace_id");
--> statement-breakpoint
-- Existing owners become Workspace Admins. The Owner of each personal
-- Organization is already an Organization Owner through the backfill above.
INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role")
SELECT "id", "organization_id", "user_id", 'admin'
FROM "workspaces";
--> statement-breakpoint
ALTER TABLE "workflows" DROP CONSTRAINT "workflows_workspace_id_workspaces_id_fk";
--> statement-breakpoint
ALTER TABLE "workflows"
  ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "workflows"
  ADD CONSTRAINT "workflows_workspace_id_workspaces_id_fk"
  FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;
--> statement-breakpoint
CREATE TABLE "organization_invitations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL,
  "normalized_email" varchar(320) NOT NULL,
  "role" text NOT NULL,
  "token_hash" varchar(64) NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "invited_by" uuid NOT NULL,
  "accepted_by" uuid,
  "accepted_at" timestamp with time zone,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "revoked_at" timestamp with time zone,
  CONSTRAINT "organization_invitations_role_check" CHECK ("role" IN ('admin', 'member')),
  CONSTRAINT "organization_invitations_status_check" CHECK ("status" IN ('pending', 'accepted', 'expired', 'revoked')),
  CONSTRAINT "organization_invitations_normalized_email_check"
    CHECK ("normalized_email" = lower(btrim("normalized_email")) AND position(' ' in "normalized_email") = 0),
  CONSTRAINT "organization_invitations_token_hash_check"
    CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "organization_invitations_expiry_check"
    CHECK ("expires_at" > "created_at"),
  CONSTRAINT "organization_invitations_accepted_state_check"
    CHECK (("status" = 'accepted' AND "accepted_by" IS NOT NULL AND "accepted_at" IS NOT NULL) OR ("status" <> 'accepted' AND "accepted_by" IS NULL AND "accepted_at" IS NULL)),
  CONSTRAINT "organization_invitations_organization_id_organizations_id_fk"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "organization_invitations_inviter_membership_fk"
    FOREIGN KEY ("organization_id", "invited_by")
    REFERENCES "organization_memberships"("organization_id", "user_id")
    ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "organization_invitations_accepted_by_users_id_fk"
    FOREIGN KEY ("accepted_by") REFERENCES "auth"."users"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION
);
--> statement-breakpoint
CREATE UNIQUE INDEX "organization_invitations_pending_email_unique"
  ON "organization_invitations" USING btree ("organization_id", "normalized_email")
  WHERE "status" = 'pending';
--> statement-breakpoint
CREATE UNIQUE INDEX "organization_invitations_token_hash_unique"
  ON "organization_invitations" USING btree ("token_hash");
--> statement-breakpoint
CREATE INDEX "organization_invitations_expires_at_idx"
  ON "organization_invitations" USING btree ("expires_at");
--> statement-breakpoint
CREATE TABLE "workspace_invitations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "organization_id" uuid NOT NULL,
  "normalized_email" varchar(320) NOT NULL,
  "role" text NOT NULL,
  "token_hash" varchar(64) NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "invited_by" uuid NOT NULL,
  "accepted_by" uuid,
  "accepted_at" timestamp with time zone,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "revoked_at" timestamp with time zone,
  CONSTRAINT "workspace_invitations_role_check" CHECK ("role" IN ('admin', 'editor', 'viewer')),
  CONSTRAINT "workspace_invitations_status_check" CHECK ("status" IN ('pending', 'accepted', 'expired', 'revoked')),
  CONSTRAINT "workspace_invitations_normalized_email_check"
    CHECK ("normalized_email" = lower(btrim("normalized_email")) AND position(' ' in "normalized_email") = 0),
  CONSTRAINT "workspace_invitations_token_hash_check"
    CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "workspace_invitations_expiry_check"
    CHECK ("expires_at" > "created_at"),
  CONSTRAINT "workspace_invitations_accepted_state_check"
    CHECK (("status" = 'accepted' AND "accepted_by" IS NOT NULL AND "accepted_at" IS NOT NULL) OR ("status" <> 'accepted' AND "accepted_by" IS NULL AND "accepted_at" IS NULL)),
  CONSTRAINT "workspace_invitations_workspace_organization_fk"
    FOREIGN KEY ("workspace_id", "organization_id")
    REFERENCES "workspaces"("id", "organization_id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "workspace_invitations_inviter_membership_fk"
    FOREIGN KEY ("organization_id", "invited_by")
    REFERENCES "organization_memberships"("organization_id", "user_id")
    ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "workspace_invitations_accepted_by_users_id_fk"
    FOREIGN KEY ("accepted_by") REFERENCES "auth"."users"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION
);
--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_invitations_pending_email_unique"
  ON "workspace_invitations" USING btree ("workspace_id", "normalized_email")
  WHERE "status" = 'pending';
--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_invitations_token_hash_unique"
  ON "workspace_invitations" USING btree ("token_hash");
--> statement-breakpoint
CREATE INDEX "workspace_invitations_expires_at_idx"
  ON "workspace_invitations" USING btree ("expires_at");
--> statement-breakpoint
