import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresProjectGitHubInstallationLifecycleAdapter } from "../src/postgres-project-github-installation-lifecycle.js";

const event = {
  deliveryId: "00000000-0000-4000-8000-000000000001",
  installationId: "90001",
  action: "suspend" as const,
  providerUpdatedAt: "2026-12-31T12:00:00.000Z"
};

function persistenceWithTransaction(run: (query: ReturnType<typeof vi.fn>) => Promise<unknown>) {
  const query = vi.fn();
  void run(query);
  const transaction = vi.fn(async (work: (session: { query: typeof query }) => Promise<unknown>) =>
    success(await work({ query })));
  const persistence = { query, transaction } as unknown as PersistencePort;
  return { persistence, query, transaction, run: () => run(query) };
}

describe("GitHub installation lifecycle persistence", () => {
  it("applies suspension atomically and fences active sync revisions", async () => {
    const { persistence, query, transaction } = persistenceWithTransaction(async q => {
      q.mockResolvedValueOnce([{ delivery_id: event.deliveryId }])
        .mockResolvedValueOnce([{ organization_id: "org-1", status: "suspended" }])
        .mockResolvedValueOnce([]);
    });
    const adapter = createPostgresProjectGitHubInstallationLifecycleAdapter(persistence);
    const result = await adapter.applyVerifiedEvent(event);
    expect(result).toEqual({ ok: true, value: { outcome: "applied", organizationId: "org-1", status: "suspended" } });
    expect(transaction).toHaveBeenCalledOnce();
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[0]?.[0].text).toContain('ON CONFLICT ("delivery_id") DO NOTHING');
    expect(query.mock.calls[1]?.[0].text).toContain('"provider_updated_at" <= $3::timestamptz');
    expect(query.mock.calls[2]?.[0].text).toContain('"sync_revision" = "sync_revision" + 1');
    expect(query.mock.calls[2]?.[0].values).toEqual(["90001", "failed", "GITHUB_INSTALLATION_SUSPENDED"]);
  });

  it("treats a repeated delivery as an idempotent duplicate", async () => {
    const { persistence, query } = persistenceWithTransaction(async q => {
      q.mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ installation_id: "90001", action: "suspend", provider_updated_at: "2026-12-31T12:00:00.000000Z" }])
        .mockResolvedValueOnce([{ organization_id: "org-1", status: "suspended" }]);
    });
    const result = await createPostgresProjectGitHubInstallationLifecycleAdapter(persistence).applyVerifiedEvent(event);
    expect(result).toEqual({ ok: true, value: { outcome: "duplicate", organizationId: "org-1", status: "suspended" } });
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("does not allow a delivery identifier to be reused for a different event", async () => {
    const { persistence } = persistenceWithTransaction(async q => {
      q.mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ installation_id: "90002", action: "deleted", provider_updated_at: "2026-12-31T12:00:00.000000Z" }]);
    });
    const result = await createPostgresProjectGitHubInstallationLifecycleAdapter(persistence).applyVerifiedEvent(event);
    expect(result).toMatchObject({ ok: false, error: { code: "GITHUB_INSTALLATION_EVENT_CONFLICT" } });
  });

  it("records old provider events without reversing a newer installation state", async () => {
    const { persistence, query } = persistenceWithTransaction(async q => {
      q.mockResolvedValueOnce([{ delivery_id: event.deliveryId }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ organization_id: "org-1", status: "suspended", provider_updated_at: "2026-12-31T13:00:00.000000Z" }]);
    });
    const result = await createPostgresProjectGitHubInstallationLifecycleAdapter(persistence).applyVerifiedEvent(event);
    expect(result).toMatchObject({ ok: true, value: { outcome: "stale", organizationId: "org-1" } });
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("rejects malformed or unsupported events before persistence", async () => {
    const { persistence, transaction } = persistenceWithTransaction(async () => []);
    const result = await createPostgresProjectGitHubInstallationLifecycleAdapter(persistence).applyVerifiedEvent({
      ...event, deliveryId: "invalid"
    });
    expect(result).toMatchObject({ ok: false, error: { code: "GITHUB_INSTALLATION_EVENT_INVALID" } });
    expect(transaction).not.toHaveBeenCalled();
  });
});
