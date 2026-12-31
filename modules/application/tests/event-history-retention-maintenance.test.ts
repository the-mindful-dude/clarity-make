import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { EventHistoryPort } from "@repo/core/client";
import { createEventHistoryRetentionMaintenance } from "../src/maintenance/event-history-retention.js";

function setup() {
  const pruneBefore = vi.fn(async () => success({
    prunedCount: 1, retainedFrom: "2026-12-01T00:00:00.000Z", complete: true
  }));
  const maintenance = createEventHistoryRetentionMaintenance({ pruneBefore } as Pick<EventHistoryPort, "pruneBefore">);
  return { maintenance, pruneBefore };
}

describe("event-history retention maintenance", () => {
  it("drains multiple bounded batches until the database reports completion", async () => {
    const { maintenance, pruneBefore } = setup();
    pruneBefore
      .mockResolvedValueOnce(success({ prunedCount: 100, retainedFrom: "2026-12-01T00:00:00.000Z", complete: false }))
      .mockResolvedValueOnce(success({ prunedCount: 100, retainedFrom: "2026-12-02T00:00:00.000Z", complete: false }))
      .mockResolvedValueOnce(success({ prunedCount: 25, retainedFrom: "2026-12-03T00:00:00.000Z", complete: true }));
    await expect(maintenance.run({
      before: "2026-12-04T00:00:00.000Z", batchSize: 100, maxBatches: 5
    })).resolves.toEqual(success({
      prunedCount: 225, batches: 3, retainedFrom: "2026-12-03T00:00:00.000Z", complete: true
    }));
    expect(pruneBefore).toHaveBeenCalledTimes(3);
    expect(pruneBefore).toHaveBeenNthCalledWith(1, { before: "2026-12-04T00:00:00.000Z", limit: 100 });
    expect(pruneBefore).toHaveBeenNthCalledWith(3, { before: "2026-12-04T00:00:00.000Z", limit: 100 });
  });

  it("stops when a batch makes no progress instead of spinning under concurrent pruning", async () => {
    const { maintenance, pruneBefore } = setup();
    pruneBefore.mockResolvedValueOnce(success({
      prunedCount: 0, retainedFrom: "2026-12-01T00:00:00.000Z", complete: false
    }));
    await expect(maintenance.run({ before: "2026-12-04T00:00:00.000Z" })).resolves.toEqual(success({
      prunedCount: 0, batches: 1, retainedFrom: "2026-12-01T00:00:00.000Z", complete: false
    }));
    expect(pruneBefore).toHaveBeenCalledOnce();
  });

  it("returns incomplete when the configured batch budget is exhausted", async () => {
    const { maintenance, pruneBefore } = setup();
    pruneBefore.mockResolvedValue(success({
      prunedCount: 100, retainedFrom: "2026-12-02T00:00:00.000Z", complete: false
    }));
    await expect(maintenance.run({
      before: "2026-12-04T00:00:00.000Z", batchSize: 100, maxBatches: 2
    })).resolves.toEqual(success({
      prunedCount: 200, batches: 2, retainedFrom: "2026-12-02T00:00:00.000Z", complete: false
    }));
    expect(pruneBefore).toHaveBeenCalledTimes(2);
  });

  it("propagates structured adapter errors without continuing", async () => {
    const { maintenance, pruneBefore } = setup();
    pruneBefore.mockResolvedValueOnce(failure({
      code: "EVENT_HISTORY_RETENTION_UNAVAILABLE", message: "Unavailable", retryable: true
    }));
    await expect(maintenance.run({ before: "2026-12-04T00:00:00.000Z" })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_HISTORY_RETENTION_UNAVAILABLE", retryable: true }
    });
    expect(pruneBefore).toHaveBeenCalledOnce();
  });

  it.each([
    { before: "not-a-date" },
    { before: "2026-12-04T00:00:00.000Z", batchSize: 0 },
    { before: "2026-12-04T00:00:00.000Z", batchSize: 10_001 },
    { before: "2026-12-04T00:00:00.000Z", maxBatches: 101 },
    { before: "2026-12-04T00:00:00.000Z", maxBatches: 0 }
  ])("rejects invalid maintenance input %# before touching storage", async input => {
    const { maintenance, pruneBefore } = setup();
    await expect(maintenance.run(input)).resolves.toMatchObject({
      ok: false, error: { code: "INVALID_EVENT_HISTORY_RETENTION_MAINTENANCE_INPUT" }
    });
    expect(pruneBefore).not.toHaveBeenCalled();
  });

  it("rejects malformed adapter results rather than reporting false progress", async () => {
    const { maintenance, pruneBefore } = setup();
    pruneBefore.mockResolvedValueOnce(success({
      prunedCount: -1, retainedFrom: "invalid", complete: false
    }));
    await expect(maintenance.run({ before: "2026-12-04T00:00:00.000Z" })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_HISTORY_RETENTION_RESULT_INVALID" }
    });
  });

  it("sanitizes unexpected adapter exceptions", async () => {
    const { maintenance, pruneBefore } = setup();
    pruneBefore.mockRejectedValueOnce(new Error("sensitive database detail"));
    await expect(maintenance.run({ before: "2026-12-04T00:00:00.000Z" })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_HISTORY_RETENTION_MAINTENANCE_FAILED", retryable: true }
    });
  });
});
