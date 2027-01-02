import { createPortToken, failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";

export interface VerifiedGitHubInstallationRegistration {
  readonly organizationId: string;
  readonly installationId: string;
  readonly accountLogin: string;
  readonly accountType: "Organization";
  readonly providerUpdatedAt: string;
}
export interface ProjectGitHubInstallationRegistrationPort {
  /** Metadata must come from a server-side GitHub API verification, never from browser input. */
  registerVerifiedInstallation(actorId: string, input: VerifiedGitHubInstallationRegistration): Promise<Result<{
    readonly organizationId: string;
    readonly installationId: string;
    readonly accountLogin: string;
    readonly status: "active";
    readonly providerUpdatedAt: string;
  }>>;
}
const INVALID = { code: "GITHUB_INSTALLATION_REGISTRATION_INVALID", message: "The verified GitHub installation metadata is invalid.", retryable: false } as const;
const FORBIDDEN = { code: "GITHUB_INSTALLATION_REGISTRATION_FORBIDDEN", message: "Only an Organization owner or administrator can connect its GitHub App installation.", retryable: false } as const;
const CONFLICT = { code: "GITHUB_INSTALLATION_REGISTRATION_CONFLICT", message: "This GitHub App installation is already associated with another Organization or has newer provider state.", retryable: false } as const;
const UNAVAILABLE = { code: "GITHUB_INSTALLATION_REGISTRATION_UNAVAILABLE", message: "The GitHub App installation association could not be persisted.", retryable: true } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createPostgresProjectGitHubInstallationRegistrationAdapter(
  persistence: PersistencePort
): ProjectGitHubInstallationRegistrationPort {
  return {
    async registerVerifiedInstallation(actorId, input) {
      if (!UUID.test(actorId) || !UUID.test(input?.organizationId ?? "") ||
        typeof input?.installationId !== "string" || !/^[0-9]{1,32}$/.test(input.installationId) ||
        typeof input?.accountLogin !== "string" || !/^[A-Za-z0-9-]{1,39}$/.test(input.accountLogin) ||
        input.accountType !== "Organization" ||
        typeof input?.providerUpdatedAt !== "string" || !Number.isFinite(Date.parse(input.providerUpdatedAt))) {
        return failure(INVALID);
      }
      const authorized = await persistence.query<{ allowed: boolean }>({
        text: `SELECT EXISTS (
          SELECT 1 FROM "organization_memberships"
          WHERE "organization_id" = $1::uuid AND "user_id" = $2::uuid
            AND "role" IN ('owner', 'admin')
        ) AS "allowed"`,
        values: [input.organizationId, actorId]
      });
      if (!authorized.ok) return failure(UNAVAILABLE);
      if (!authorized.value[0]?.allowed) return failure(FORBIDDEN);

      const persisted = await persistence.query<{
        organization_id: string;
        installation_id: string;
        account_login: string;
        status: string;
        provider_updated_at: string;
      }>({
        text: `INSERT INTO "organization_github_installations"
          ("organization_id", "installation_id", "account_login", "account_type", "status", "provider_updated_at")
        VALUES ($1::uuid, $2, $3, 'Organization', 'active', $4::timestamptz)
        ON CONFLICT ("organization_id") DO UPDATE SET
          "account_login" = EXCLUDED."account_login",
          "status" = 'active',
          "provider_updated_at" = EXCLUDED."provider_updated_at",
          "updated_at" = clock_timestamp()
        WHERE "organization_github_installations"."installation_id" = EXCLUDED."installation_id"
          AND "organization_github_installations"."account_type" = 'Organization'
          AND "organization_github_installations"."provider_updated_at" <= EXCLUDED."provider_updated_at"
        RETURNING "organization_id", "installation_id", "account_login", "status",
          to_char("provider_updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "provider_updated_at"`,
        values: [input.organizationId, input.installationId, input.accountLogin.toLowerCase(), input.providerUpdatedAt]
      });
      if (!persisted.ok) return failure(UNAVAILABLE);
      const row = persisted.value[0];
      if (!row) return failure(CONFLICT);
      return success({
        organizationId: row.organization_id,
        installationId: row.installation_id,
        accountLogin: row.account_login,
        status: "active" as const,
        providerUpdatedAt: row.provider_updated_at
      });
    }
  };
}

export const projectGitHubInstallationRegistrationPort = createPortToken<ProjectGitHubInstallationRegistrationPort>("projects.github-installation-registration");
