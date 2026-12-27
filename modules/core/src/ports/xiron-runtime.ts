import { createPortToken } from "./token.js";
import type { Result } from "../contracts/result.js";

export interface XironAssemblyKey {
  readonly assembly_id: string;
  readonly version?: string;
  readonly hash?: string;
  readonly env?: string;
}

export interface XironAssemblyRegistration {
  readonly assembly: unknown;
  readonly key?: XironAssemblyKey;
  readonly execution_configurations?: unknown;
  readonly force?: boolean;
}

export interface XironInstance {
  readonly id: string;
  readonly status: string;
  readonly assembly_id: string;
  readonly version?: string;
  readonly hash?: string;
  readonly env?: string;
}

export interface XironExecution {
  readonly id: string;
  readonly correlation_id?: string;
  readonly status: string;
  readonly started_at?: number;
  readonly completed_at?: number;
  readonly error?: string;
  readonly parent_execution_id?: string;
}

export interface XironExecutionResult {
  readonly execution_id: string;
  readonly instance_id?: string;
  readonly status: string;
  readonly result?: unknown;
  readonly error?: { readonly code?: string; readonly message: string };
  readonly completed_at?: string;
  readonly attempt_id?: string;
}

export interface XironExecuteInput {
  readonly params?: Readonly<Record<string, unknown>>;
  readonly mode?: "wait" | "detach";
  readonly attempt_id?: string;
  readonly logical_operation_id?: string;
}

export interface XironSignalInput {
  readonly deliveryId: string;
  readonly payload?: Readonly<Record<string, unknown>>;
  readonly correlationKey?: string;
}

/**
 * Clarity's transport boundary to the Xiron Engine public HTTP API.
 * Execution durability, scheduling, retries and recovery remain Xiron-owned.
 */
export interface XironRuntimePort {
  registerAssembly(input: XironAssemblyRegistration, signal?: AbortSignal): Promise<Result<unknown>>;
  createInstance(key: XironAssemblyKey, signal?: AbortSignal): Promise<Result<XironInstance>>;
  execute(instanceId: string, input: XironExecuteInput, signal?: AbortSignal): Promise<Result<unknown>>;
  getExecution(instanceId: string, executionId: string, signal?: AbortSignal): Promise<Result<XironExecution>>;
  getExecutionResult(instanceId: string, executionId: string, signal?: AbortSignal): Promise<Result<XironExecutionResult>>;
  cancelExecution(instanceId: string, executionId: string, reason?: string, signal?: AbortSignal): Promise<Result<XironExecution>>;
  deliverSignal(executionId: string, signalName: string, input: XironSignalInput, signal?: AbortSignal): Promise<Result<unknown>>;
}

export const xironRuntimePort = createPortToken<XironRuntimePort>("runtime.xiron");
