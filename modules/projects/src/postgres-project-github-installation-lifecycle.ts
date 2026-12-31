import { createPortToken, failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";

export type GitHubInstallationLifecycleAction = "suspend" | "unsuspend" | "deleted";
export interface VerifiedGitHubInstallationEvent {
  /** GitHub X-GitHub-Delivery; globally unique per webhook delivery. */
  readonly deliveryId: string;
  readonly installationId: string;
  readonly action: GitHubInstallationLifecycleAction;
  /** installation.updated_at from the signed webhook payload, not server receive time. */
  readonly providerUpdatedAt: string;
}
export interface GitHubInstallationLifecycleResult {
  readonly outcome: "applied" | "duplicate" | "stale";
  readonly organizationId: string;
  readonly status: "active" | "suspended" | "uninstalled";
}
export interface ProjectGitHubInstallationLifecyclePort {
  /** Accept only after the HTTP boundary has verified X-Hub-Signature-256 against the raw body. */
  applyVerifiedEvent(event: VerifiedGitHubInstallationEvent): Promise<Result<GitHubInstallationLifecycleResult>>;
}
const INVALID = { code: "GITHUB_INSTALLATION_EVENT_INVALID", message: "The verified GitHub installation event is invalid.", retryable: false } as const;
const CONFLICT = { code: "GITHUB_INSTALLATION_EVENT_CONFLICT", message: "The GitHub webhook delivery identity conflicts with an earlier event.", retryable: false } as const;
const NOT_FOUND = { code: "GITHUB_INSTALLATION_NOT_FOUND", message: "The GitHub App installation is not registered to an Organization.", retryable: false } as const;
const UNAVAILABLE = { code: "GITHUB_INSTALLATION_LIFECYCLE_UNAVAILABLE", message: "The GitHub installation lifecycle event could not be persisted.", retryable: true } as const;
const INSTALLATION_ID = /^[0-9]{1,32}$/;
const DELIVERY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createPostgresProjectGitHubInstallationLifecycleAdapter(
  persistence: PersistencePort
): ProjectGitHubInstallationLifecyclePort {
  return {
    async applyVerifiedEvent(event) {
      if (!event || !DELIVERY_ID.test(event.deliveryId) ||
        !INSTALLATION_ID.test(event.installationId) ||
        !["suspend", "unsuspend", "deleted"].includes(event.action) ||
        typeof event.providerUpdatedAt !== "string" ||
        !Number.isFinite(Date.parse(event.providerUpdatedAt))) return failure(INVALID);

      const transaction = await persistence.transaction(async session => {
        const receipt = await session.query<{ delivery_id: string }>({
          text: `INSERT INTO "github_installation_webhook_deliveries"
            ("delivery_id", "installation_id", "action", "provider_updated_at")
            VALUES ($1, $2, $3, $4::timestamptz)
            ON CONFLICT ("delivery_id") DO NOTHING
            RETURNING "delivery_id"`,
          values: [event.deliveryId, event.installationId, event.action, event.providerUpdatedAt]
        });
        if (receipt.length === 0) {
          const prior = await session.query<{ installation_id: string; action: string; provider_updated_at: string }>({
            text: `SELECT "installation_id", "action",
                to_char("provider_updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "provider_updated_at"
              FROM "github_installation_webhook_deliveries" WHERE "delivery_id" = $1`,
            values: [event.deliveryId]
          });
          const existing = prior[0];
          if (!existing || existing.installation_id !== event.installationId ||
            existing.action !== event.action ||
            Date.parse(existing.provider_updated_at) !== Date.parse(event.providerUpdatedAt)) return { kind: "delivery-conflict" as const };
          const current = await session.query<{ organization_id: string; status: string }>({
            text: `SELECT "organization_id", "status" FROM "organization_github_installations" WHERE "installation_id" = $1`,
            values: [event.installationId]
          });
          if (!current[0]) return { kind: "not-found" as const };
          return { kind: "duplicate" as const, organizationId: current[0].organization_id, status: current[0].status };
        }

        const updated = await session.query<{ organization_id: string; status: string }>({
          text: `UPDATE "organization_github_installations"
            SET "status" = CASE $2
                WHEN 'suspend' THEN 'suspended'
                WHEN 'unsuspend' THEN 'active'
                WHEN 'deleted' THEN 'uninstalled'
              END,
              "provider_updated_at" = $3::timestamptz,
              "updated_at" = clock_timestamp()
            WHERE "installation_id" = $1
              AND "provider_updated_at" <= $3::timestamptz
            RETURNING "organization_id", "status"`,
          values: [event.installationId, event.action, event.providerUpdatedAt]
        });
        if (!updated[0]) {
          const current = await session.query<{ organization_id: string; status: string; provider_updated_at: string }>({
            text: `SELECT "organization_id", "status",
                to_char("provider_updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "provider_updated_at"
              FROM "organization_github_installations" WHERE "installation_id" = $1`,
            values: [event.installationId]
          });
          if (!current[0]) return { kind: "not-found" as const };
          return { kind: "stale" as const, organizationId: current[0].organization_id, status: current[0].status };
        }

        if (event.action === "suspend" || event.action === "deleted") {
          const status = event.action === "deleted" ? "disconnected" : "failed";
          const errorCode = event.action === "deleted" ? "GITHUB_INSTALLATION_UNINSTALLED" : "GITHUB_INSTALLATION_SUSPENDED";
          await session.query({
            text: `UPDATE "project_github_repositories"
              SET "sync_status" = $2,
                "sync_revision" = "sync_revision" + 1,
                "syncing_project_revision" = NULL,
                "sync_base_commit_sha" = NULL,
                "conflict" = NULL,
                "last_error_code" = $3,
                "updated_at" = clock_timestamp()
              WHERE "installation_id" = $1 AND "sync_status" <> 'disconnected'`,
            values: [event.installationId, status, errorCode]
          });
        }
        return {
          kind: "applied" as const,
          organizationId: updated[0].organization_id,
          status: updated[0].status
        };
      });
      if (!transaction.ok) return failure(UNAVAILABLE);
      switch (transaction.value.kind) {
        case "applied":
        case "duplicate":
          return success({
            outcome: transaction.value.kind,
            organizationId: transaction.value.organizationId,
            status: transaction.value.status as GitHubInstallationLifecycleResult["status"]
          });
        case "stale":
          return success({ outcome: "stale", organizationId: transaction.value.organizationId, status: transaction.value.status as GitHubInstallationLifecycleResult["status"] });
        case "not-found": return failure(NOT_FOUND);
        case "delivery-conflict": return failure(CONFLICT);
      }
    }
  };
}

export const projectGitHubInstallationLifecyclePort = createPortToken<ProjectGitHubInstallationLifecyclePort>("projects.github-installation-lifecycle");
