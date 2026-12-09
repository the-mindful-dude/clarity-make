import {
  createExecution as createExecutionRecord,
  updateExecutionStatus as updateExecutionStatusRecord,
} from "@repo/db";
import { apiApplication } from "../composition/providers.js";
import { RuntimeActionType } from "@repo/shared";

export async function createExecution(input: {
  workflowId: string;
  workflowVersionId?: string;
  userId: string;
}) {
  const execution = await createExecutionRecord(input);
  if (!execution) return execution;

  await apiApplication.realtime.workflowRuntime(input.workflowId).dispatch(
    RuntimeActionType.ADD_EXECUTION,
    { execution },
  );
  return execution;
}

export async function updateExecutionStatus(
  params: {
    executionId: string;
    userId: string;
    status: "pending" | "running" | "success" | "failed";
    finishedAt?: Date;
    result?: unknown;
  },
  workflowId?: string,
) {
  const updated = workflowId === undefined
    ? await updateExecutionStatusRecord(params)
    : await updateExecutionStatusRecord(params, workflowId);
  if (!updated) return updated;

  const resolvedWorkflowId = workflowId ?? updated.workflowId;
  if (resolvedWorkflowId) {
    await apiApplication.realtime.workflowRuntime(resolvedWorkflowId).dispatch(
      RuntimeActionType.UPDATE_EXECUTION,
      {
        executionId: updated.id,
        payload: {
          status: params.status,
          finishedAt: params.finishedAt,
          result: params.result,
        },
      },
    );
  }
  return updated;
}
