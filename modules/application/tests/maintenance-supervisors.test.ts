import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import { createInvitationExpiryWorkerSupervisor, createEventHistoryRetentionWorkerSupervisor, createInvitationDeliveryKeyRotationWorkerSupervisor } from "../src/maintenance.js";

describe("maintenance worker supervisors", () => {
  it("supervises bounded invitation expiry and stops without another pass", async () => {
    const worker = { run: vi.fn(async (input?: { readonly limit?: number }) => success({ organizationExpired: input?.limit ?? 0, workspaceExpired: 2, totalExpired: (input?.limit ?? 0) + 2 })) };
    const supervisor = createInvitationExpiryWorkerSupervisor(worker as never, { limit: 7 }, { pollIntervalMs: 60_000 });
    const lifecycle = supervisor.start();
    await vi.waitFor(() => expect(worker.run).toHaveBeenCalledOnce());
    expect(worker.run).toHaveBeenCalledWith({ limit: 7 });
    await supervisor.stop();
    await lifecycle;
    expect(supervisor.getSnapshot().status).toBe("stopped");
    expect(worker.run).toHaveBeenCalledOnce();
  });

  it("supervises retention with an explicit stable cutoff", async () => {
    const worker = { run: vi.fn(async (input: { readonly before: string; readonly batchSize?: number; readonly maxBatches?: number }) => success({ prunedCount: 3, batches: 1, retainedFrom: input.before, complete: true })) };
    const input = { before: "2026-12-01T00:00:00.000Z", batchSize: 250, maxBatches: 4 } as const;
    const supervisor = createEventHistoryRetentionWorkerSupervisor(worker as never, input, { pollIntervalMs: 60_000 });
    const lifecycle = supervisor.start();
    await vi.waitFor(() => expect(worker.run).toHaveBeenCalledOnce());
    expect(worker.run).toHaveBeenCalledWith(input);
    await supervisor.stop();
    await lifecycle;
    expect(supervisor.getSnapshot().status).toBe("stopped");
    expect(worker.run).toHaveBeenCalledOnce();
  });
});
