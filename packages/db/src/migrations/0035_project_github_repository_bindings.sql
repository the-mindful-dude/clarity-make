CREATE UNIQUE INDEX IF NOT EXISTS "workflows_id_workspace_id_uidx"
    ON "workflows" ("id", "workspace_id");

--> statement-breakpoint

CREATE TABLE "organization_github_installations" (
    "organization_id" uuid PRIMARY KEY NOT NULL,
    "installation_id" varchar(32) NOT NULL,
    "account_login" varchar(39) NOT NULL,
    "account_type" text NOT NULL,
    "status" text DEFAULT 'active' NOT NULL,
    "installed_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "organization_github_installations_account_type_check"
      CHECK ("account_type" IN ('Organization', 'User')),
    CONSTRAINT "organization_github_installations_status_check"
      CHECK ("status" IN ('active', 'suspended', 'uninstalled')),
    CONSTRAINT "organization_github_installations_installation_id_check"
      CHECK ("installation_id" ~ '^[0-9]+$'),
    CONSTRAINT "organization_github_installations_account_login_check"
      CHECK (length(btrim("account_login")) > 0),
    CONSTRAINT "organization_github_installations_organization_fk"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE
);

--> statement-breakpoint

CREATE UNIQUE INDEX "organization_github_installations_installation_id_uidx"
    ON "organization_github_installations" ("installation_id");
CREATE UNIQUE INDEX "organization_github_installations_org_installation_uidx"
    ON "organization_github_installations" ("organization_id", "installation_id");
CREATE INDEX "organization_github_installations_account_idx"
    ON "organization_github_installations" ("account_login");

--> statement-breakpoint

CREATE TABLE "project_github_repositories" (
    "project_id" uuid PRIMARY KEY NOT NULL,
    "workspace_id" uuid NOT NULL,
    "organization_id" uuid NOT NULL,
    "installation_id" varchar(32) NOT NULL,
    "repository_id" varchar(32) NOT NULL,
    "repository_full_name" varchar(100) NOT NULL,
    "repository_url" text NOT NULL,
    "default_branch" varchar(255) NOT NULL,
    "branch" varchar(255) NOT NULL,
    "assembly_path" varchar(1024) DEFAULT 'assembly.json' NOT NULL,
    "last_synced_commit_sha" varchar(40),
    "last_synced_project_revision" integer,
    "syncing_project_revision" integer,
    "sync_base_commit_sha" varchar(40),
    "sync_status" text DEFAULT 'idle' NOT NULL,
    "sync_revision" integer DEFAULT 1 NOT NULL,
    "conflict" jsonb,
    "last_error_code" varchar(128),
    "connected_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "project_github_repositories_workspace_organization_fk"
      FOREIGN KEY ("workspace_id", "organization_id")
      REFERENCES "workspaces"("id", "organization_id") ON DELETE CASCADE,
    CONSTRAINT "project_github_repositories_project_workspace_fk"
      FOREIGN KEY ("project_id", "workspace_id")
      REFERENCES "workflows"("id", "workspace_id") ON DELETE CASCADE,
    CONSTRAINT "project_github_repositories_installation_organization_fk"
      FOREIGN KEY ("organization_id", "installation_id")
      REFERENCES "organization_github_installations"("organization_id", "installation_id") ON DELETE RESTRICT,
    CONSTRAINT "project_github_repositories_sync_status_check"
      CHECK ("sync_status" IN ('idle', 'syncing', 'synced', 'conflict', 'failed', 'disconnected')),
    CONSTRAINT "project_github_repositories_sync_revision_check"
      CHECK ("sync_revision" > 0),
    CONSTRAINT "project_github_repositories_project_revision_check"
      CHECK (("last_synced_project_revision" IS NULL OR "last_synced_project_revision" > 0)
        AND ("syncing_project_revision" IS NULL OR "syncing_project_revision" > 0)),
    CONSTRAINT "project_github_repositories_sha_check"
      CHECK (("last_synced_commit_sha" IS NULL OR "last_synced_commit_sha" ~ '^[0-9a-f]{40}$')
        AND ("sync_base_commit_sha" IS NULL OR "sync_base_commit_sha" ~ '^[0-9a-f]{40}$')),
    CONSTRAINT "project_github_repositories_branch_check"
      CHECK (length(btrim("default_branch")) > 0 AND length(btrim("branch")) > 0),
    CONSTRAINT "project_github_repositories_full_name_check"
      CHECK ("repository_full_name" ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
    CONSTRAINT "project_github_repositories_url_check"
      CHECK ("repository_url" ~ '^https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/?$'),
    CONSTRAINT "project_github_repositories_sync_state_check"
      CHECK (("sync_status" = 'syncing' AND "syncing_project_revision" IS NOT NULL)
        OR ("sync_status" <> 'syncing' AND "syncing_project_revision" IS NULL)),
    CONSTRAINT "project_github_repositories_conflict_state_check"
      CHECK (("sync_status" = 'conflict' AND "conflict" IS NOT NULL)
        OR ("sync_status" <> 'conflict' AND "conflict" IS NULL))
);

--> statement-breakpoint

CREATE UNIQUE INDEX "project_github_repositories_project_workspace_uidx"
    ON "project_github_repositories" ("project_id", "workspace_id");
CREATE UNIQUE INDEX "project_github_repositories_repository_id_uidx"
    ON "project_github_repositories" ("repository_id");
CREATE UNIQUE INDEX "project_github_repositories_installation_full_name_uidx"
    ON "project_github_repositories" ("installation_id", "repository_full_name");
CREATE INDEX "project_github_repositories_workspace_status_idx"
    ON "project_github_repositories" ("workspace_id", "sync_status", "updated_at");
