import { beforeEach, describe, expect, it, vi } from "vitest";
import { RuntimeActionType } from "@repo/shared";

const mocks = vi.hoisted(() => ({
  createExecutionRecord: vi.fn(),
  updateExecutionStatusRecord: vi.fn(),
  dispatch: vi.fn(),
  workflowRuntimeBroadcast: vi.fn(),
  realtimeTransport: {
    publish: vi.fn(async () => ({ ok: true as const, value: undefined })),
  },
}));

vi.mock("@repo/db", () => ({
  createExecution: mocks.createExecutionRecord,
  updateExecutionStatus: mocks.updateExecutionStatusRecord,
}));

vi.mock("@repo/application/api", () => ({
  workflowRuntimeBroadcast: mocks.workflowRuntimeBroadcast,
}));

vi.mock("../src/adapters/realtime-transport.js", () => ({
  realtimeTransport: mocks.realtimeTransport,
}));

import {
  createExecution,
  updateExecutionStatus,
} from "../src/adapters/executionRepository.js";

describe("execution repository application adapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.workflowRuntimeBroadcast.mockReturnValue({ dispatch: mocks.dispatch });
    mocks.createExecutionRecord.mockResolvedValue({
      id: "execution-1",
      workflowId: "workflow-1",
    });
    mocks.updateExecutionStatusRecord.mockResolvedValue({
      id: "execution-1",
      workflowId: "workflow-1",
      status: "success",
    });
    mocks.dispatch.mockResolvedValue(undefined);
  });

  it("publishes the created execution only after persistence succeeds", async () => {
    const execution = await createExecution({
      workflowId: "workflow-1",
      workflowVersionId: "version-1",
      userId: "user-1",
    });

    expect(mocks.createExecutionRecord).toHaveBeenCalledWith({
      workflowId: "workflow-1",
      workflowVersionId: "version-1",
      userId: "user-1",
    });
    expect(mocks.workflowRuntimeBroadcast).toHaveBeenCalledWith(mocks.realtimeTransport, "workflow-1");
    expect(mocks.dispatch).toHaveBeenCalledWith(
      RuntimeActionType.ADD_EXECUTION,
      { execution },
    );
  });

  it("does not publish when persistence fails", async () => {
    mocks.createExecutionRecord.mockRejectedValue(new Error("database unavailable"));

    await expect(createExecution({
      workflowId: "workflow-1",
      userId: "user-1",
    })).rejects.toThrow("database unavailable");

    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it("publishes an update using the trusted workflow id", async () => {
    const params = {
      executionId: "execution-1",
      userId: "user-1",
      status: "success" as const,
      result: { ok: true },
    };

    await updateExecutionStatus(params, "workflow-1");

    expect(mocks.updateExecutionStatusRecord).toHaveBeenCalledWith(
      params,
      "workflow-1",
    );
    expect(mocks.dispatch).toHaveBeenCalledWith(
      RuntimeActionType.UPDATE_EXECUTION,
      {
        executionId: "execution-1",
        payload: {
          status: "success",
          finishedAt: undefined,
          result: { ok: true },
        },
      },
    );
  });

  it("derives the workflow id from the persisted execution when omitted", async () => {
    await updateExecutionStatus({
      executionId: "execution-1",
      userId: "user-1",
      status: "success",
    });

    expect(mocks.updateExecutionStatusRecord).toHaveBeenCalledTimes(1);
    expect(mocks.updateExecutionStatusRecord).toHaveBeenCalledWith({
      executionId: "execution-1",
      userId: "user-1",
      status: "success",
    });
    expect(mocks.workflowRuntimeBroadcast).toHaveBeenCalledWith(mocks.realtimeTransport, "workflow-1");
  });
});
