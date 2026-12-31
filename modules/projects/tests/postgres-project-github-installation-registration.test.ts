import { describe, expect, it, vi } from "vitest";
import { success, failure } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresProjectGitHubInstallationRegistrationAdapter } from "../src/postgres-project-github-installation-registration.js";

const actorId = "00000000-0000-4000-8000-000000000001";
const organizationId = "00000000-0000-4000-8000-000000000002";
const input = {
  organizationId, installationId: "90001", accountLogin: "Acme",
  accountType: "Organization" as const, providerUpdatedAt: "2026-12-31T12:00:00.000Z"
};
function setup(responses: unknown[], queryFailureAt?: number) {
  let index = 0;
  const query = vi.fn(async (_statement: { readonly text: string; readonly values: readonly unknown[] }) => {
    const current = index++;
    return current === queryFailureAt ? failure({ code: "DB_ERROR", message: "db", retryable: true }) : success(responses[current] ?? []);
  });
  return { adapter: createPostgresProjectGitHubInstallationRegistrationAdapter({ query } as unknown as PersistencePort), query };
}
describe("PostgreSQL GitHub installation registration", () => {
  it("registers provider-verified Organization installation metadata for an Organization admin", async () => {
    const { adapter, query } = setup([[{ allowed: true }], [{
      organization_id: organizationId, installation_id: "90001", account_login: "acme",
      status: "active", provider_updated_at: "2026-12-31T12:00:00.000000Z"
    }]]);
    const result = await adapter.registerVerifiedInstallation(actorId, input);
    expect(result.ok).toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1]?.[0]).toMatchObject({
      values: [organizationId, "90001", "acme", input.providerUpdatedAt]
    });
    expect(query.mock.calls[1]?.[0].text).toContain('WHERE "organization_github_installations"."installation_id" = EXCLUDED."installation_id"');
    expect(query.mock.calls[1]?.[0].text).toContain('"provider_updated_at" <= EXCLUDED."provider_updated_at"');
  });
  it("denies non-admins before attempting to associate the installation", async () => {
    const { adapter, query } = setup([[{ allowed: false }]]);
    const result = await adapter.registerVerifiedInstallation(actorId, input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GITHUB_INSTALLATION_REGISTRATION_FORBIDDEN");
    expect(query).toHaveBeenCalledTimes(1);
  });
  it("rejects reassignment and stale provider metadata when the upsert returns no row", async () => {
    const { adapter } = setup([[{ allowed: true }], []]);
    const result = await adapter.registerVerifiedInstallation(actorId, input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GITHUB_INSTALLATION_REGISTRATION_CONFLICT");
  });
  it("fails closed when the organization authorization lookup is unavailable", async () => {
    const { adapter } = setup([], 0);
    const result = await adapter.registerVerifiedInstallation(actorId, input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.retryable).toBe(true);
  });
  it("rejects User installations and malformed identities", async () => {
    const { adapter, query } = setup([]);
    const result = await adapter.registerVerifiedInstallation(actorId, { ...input, accountType: "User" as never });
    expect(result.ok).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });
});
