-- FND-024: validate avatar candidates independently before applying provider fallback.
-- An unsafe preferred avatar must not mask a safe secondary picture URL.
CREATE OR REPLACE FUNCTION "public"."sync_organization_user_profile"()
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
    WHEN jsonb_typeof(NEW."raw_user_meta_data") = 'object' THEN COALESCE(
      CASE
        WHEN NULLIF(btrim(jsonb_extract_path_text(NEW."raw_user_meta_data", 'avatar_url')), '') ~* '^https?://'
          THEN NULLIF(btrim(jsonb_extract_path_text(NEW."raw_user_meta_data", 'avatar_url')), '')
        ELSE NULL
      END,
      CASE
        WHEN NULLIF(btrim(jsonb_extract_path_text(NEW."raw_user_meta_data", 'picture')), '') ~* '^https?://'
          THEN NULLIF(btrim(jsonb_extract_path_text(NEW."raw_user_meta_data", 'picture')), '')
        ELSE NULL
      END
    )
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
UPDATE "public"."organization_user_profiles" AS profile
SET
  "avatar_url" = CASE
    WHEN jsonb_typeof(auth_user."raw_user_meta_data") = 'object' THEN COALESCE(
      CASE
        WHEN NULLIF(btrim(jsonb_extract_path_text(auth_user."raw_user_meta_data", 'avatar_url')), '') ~* '^https?://'
          THEN NULLIF(btrim(jsonb_extract_path_text(auth_user."raw_user_meta_data", 'avatar_url')), '')
        ELSE NULL
      END,
      CASE
        WHEN NULLIF(btrim(jsonb_extract_path_text(auth_user."raw_user_meta_data", 'picture')), '') ~* '^https?://'
          THEN NULLIF(btrim(jsonb_extract_path_text(auth_user."raw_user_meta_data", 'picture')), '')
        ELSE NULL
      END
    )
    ELSE NULL
  END,
  "updated_at" = now()
FROM "auth"."users" AS auth_user
WHERE auth_user."id" = profile."user_id"
  AND profile."avatar_url" IS DISTINCT FROM CASE
    WHEN jsonb_typeof(auth_user."raw_user_meta_data") = 'object' THEN COALESCE(
      CASE
        WHEN NULLIF(btrim(jsonb_extract_path_text(auth_user."raw_user_meta_data", 'avatar_url')), '') ~* '^https?://'
          THEN NULLIF(btrim(jsonb_extract_path_text(auth_user."raw_user_meta_data", 'avatar_url')), '')
        ELSE NULL
      END,
      CASE
        WHEN NULLIF(btrim(jsonb_extract_path_text(auth_user."raw_user_meta_data", 'picture')), '') ~* '^https?://'
          THEN NULLIF(btrim(jsonb_extract_path_text(auth_user."raw_user_meta_data", 'picture')), '')
        ELSE NULL
      END
    )
    ELSE NULL
  END;
