ALTER TABLE "project_github_repositories"
  ALTER COLUMN "last_synced_project_revision" TYPE bigint USING "last_synced_project_revision"::bigint,
  ALTER COLUMN "syncing_project_revision" TYPE bigint USING "syncing_project_revision"::bigint;
