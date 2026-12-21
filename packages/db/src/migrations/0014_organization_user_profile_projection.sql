-- FND-023: maintain a least-privilege Organization identity projection from Supabase Auth.
-- Supabase owns auth.users. Add only the provider columns needed by the local CI
-- baseline when they are absent; existing Supabase installations retain their types.
ALTER TABLE "auth"."users"
  ADD COLUMN IF NOT EXISTS "email" varchar(320),
  ADD COLUMN IF NOT EXISTS "email_confirmed_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "raw_user_meta_data" jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone DEFAULT now();

-- Legacy auth baselines may already have this provider metadata column as text.
-- Normalize it to JSONB before installing the projection trigger; current
-- Supabase installations already using JSONB retain their data and semantics.
ALTER TABLE "auth"."users"
  ALTER COLUMN "raw_user_meta_data" TYPE jsonb
    USING COALESCE(NULLIF("raw_user_meta_data"::text, ''), '{}')::jsonb,
  ALTER COLUMN "raw_user_meta_data" SET DEFAULT '{}'::jsonb;
--> statement-breakpoint
CREATE TABLE "organization_user_profiles" (
  "user_id" uuid PRIMARY KEY NOT NULL,
  "email" varchar(320),
  "email_verified" boolean DEFAULT false NOT NULL,
  "display_name" varchar(160),
  "avatar_url" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "organization_user_profiles_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "organization_user_profiles_verified_email_check"
    CHECK ("email_verified" = false OR "email" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX "organization_user_profiles_email_idx"
  ON "organization_user_profiles" USING btree ("email");
--> statement-breakpoint
ALTER TABLE "organization_user_profiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE FUNCTION "public"."sync_organization_user_profile"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  "metadata" jsonb;
  "provider_email" varchar(320);
  "provider_verified" boolean;
  "provider_name" varchar(160);
  "provider_avatar" text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "public"."organization_user_profiles" WHERE "user_id" = OLD."id";
    RETURN OLD;
  END IF;

  "metadata" := COALESCE(NEW."raw_user_meta_data", '{}'::jsonb);
  "provider_email" := NULLIF(lower(btrim(NEW."email")), '');
  "provider_verified" := "provider_email" IS NOT NULL AND NEW."email_confirmed_at" IS NOT NULL;
  -- Read the provider JSON directly from NEW rather than relying on a mutable
  -- local alias. Treat empty preferred keys as absent so later fallbacks work.
  "provider_name" := CASE
    WHEN jsonb_typeof(NEW."raw_user_meta_data") = 'object' THEN
      NULLIF(left(btrim(COALESCE(
        NULLIF(jsonb_extract_path_text(NEW."raw_user_meta_data", 'full_name'), ''),
        NULLIF(jsonb_extract_path_text(NEW."raw_user_meta_data", 'name'), ''),
        NULLIF(jsonb_extract_path_text(NEW."raw_user_meta_data", 'display_name'), ''),
        NULLIF(jsonb_extract_path_text(NEW."raw_user_meta_data", 'preferred_username'), '')
      )), 160), '')
    ELSE NULL
  END;
  "provider_avatar" := CASE
    WHEN jsonb_typeof(NEW."raw_user_meta_data") = 'object' THEN
      CASE
        WHEN COALESCE(
          NULLIF(btrim(jsonb_extract_path_text(NEW."raw_user_meta_data", 'avatar_url')), ''),
          NULLIF(btrim(jsonb_extract_path_text(NEW."raw_user_meta_data", 'picture')), '')
        ) ~* '^https?://' THEN COALESCE(
          NULLIF(btrim(jsonb_extract_path_text(NEW."raw_user_meta_data", 'avatar_url')), ''),
          NULLIF(btrim(jsonb_extract_path_text(NEW."raw_user_meta_data", 'picture')), '')
        )
        ELSE NULL
      END
    ELSE NULL
  END;

  INSERT INTO "public"."organization_user_profiles" (
    "user_id", "email", "email_verified", "display_name", "avatar_url", "updated_at"
  ) VALUES (
    NEW."id", "provider_email", "provider_verified", "provider_name", "provider_avatar", now()
  )
  ON CONFLICT ("user_id") DO UPDATE SET
    "email" = EXCLUDED."email",
    "email_verified" = EXCLUDED."email_verified",
    "display_name" = EXCLUDED."display_name",
    "avatar_url" = EXCLUDED."avatar_url",
    "updated_at" = EXCLUDED."updated_at";

  RETURN NEW;
END
$function$;
--> statement-breakpoint
CREATE TRIGGER "organization_user_profile_sync"
AFTER INSERT OR UPDATE OF "email", "email_confirmed_at", "raw_user_meta_data"
ON "auth"."users"
FOR EACH ROW EXECUTE FUNCTION "public"."sync_organization_user_profile"();
--> statement-breakpoint
CREATE TRIGGER "organization_user_profile_delete"
AFTER DELETE ON "auth"."users"
FOR EACH ROW EXECUTE FUNCTION "public"."sync_organization_user_profile"();
--> statement-breakpoint
INSERT INTO "organization_user_profiles" (
  "user_id", "email", "email_verified", "display_name", "avatar_url", "updated_at"
)
SELECT
  "id",
  NULLIF(lower(btrim("email")), ''),
  NULLIF(lower(btrim("email")), '') IS NOT NULL AND "email_confirmed_at" IS NOT NULL,
  CASE
    WHEN jsonb_typeof("raw_user_meta_data") = 'object' THEN
      NULLIF(left(btrim(COALESCE(
        NULLIF(jsonb_extract_path_text("raw_user_meta_data", 'full_name'), ''),
        NULLIF(jsonb_extract_path_text("raw_user_meta_data", 'name'), ''),
        NULLIF(jsonb_extract_path_text("raw_user_meta_data", 'display_name'), ''),
        NULLIF(jsonb_extract_path_text("raw_user_meta_data", 'preferred_username'), '')
      )), 160), '')
    ELSE NULL
  END,
  CASE
    WHEN jsonb_typeof("raw_user_meta_data") = 'object' AND COALESCE(
      NULLIF(btrim(jsonb_extract_path_text("raw_user_meta_data", 'avatar_url')), ''),
      NULLIF(btrim(jsonb_extract_path_text("raw_user_meta_data", 'picture')), '')
    ) ~* '^https?://' THEN COALESCE(
      NULLIF(btrim(jsonb_extract_path_text("raw_user_meta_data", 'avatar_url')), ''),
      NULLIF(btrim(jsonb_extract_path_text("raw_user_meta_data", 'picture')), '')
    )
    ELSE NULL
  END,
  COALESCE("updated_at", now())
FROM "auth"."users"
ON CONFLICT ("user_id") DO UPDATE SET
  "email" = EXCLUDED."email",
  "email_verified" = EXCLUDED."email_verified",
  "display_name" = EXCLUDED."display_name",
  "avatar_url" = EXCLUDED."avatar_url",
  "updated_at" = EXCLUDED."updated_at";
