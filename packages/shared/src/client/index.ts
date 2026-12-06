import {z} from "zod";

/**
 * Versioned schema family for client-facing graph, workflow, execution, and config contracts.
 * 
 * This module provides a family of versioned Zod schemas that replace
 * previously `any`-typed graph/config/contracts. Each version is additive:
 * v1 is the initial stable release, and future versions may add fields
 * while preserving backward compatibility.
 * 
 * Consumers should import from this module rather than relying on `any`
 * typings for graph nodes, edges, node configurations, workflows, executions,
 * or execution logs.
 * 
 * @module @neuron/shared/client
 */

export * from "./v1/graphNode";
export * from "./v1/graphEdge";
export * from "./v1/config";
export * from "./workflow";
export * from "./execution";
export * from "./execution-log";
export * from "./deployedWorkflow";

/**
 * The current schema version supported by this family.
 * 
 * Used by wire contracts and API boundaries to validate payloads against
 * the expected schema version before processing.
 */
export const schemaVersion = "1.0.0";

/**
 * Validates that a given payload conforms to a supported schema version.
 * 
 * Returns the inferred type if valid, or throws a structured Zod error
 * if the payload does not match.
 * 
 * @param payload - The payload to validate
 * @returns The inferred typed payload if valid
 * @throws {z.ZodError} If the payload does not conform to the schema
 */
/**
 * Parses an unknown payload with the caller-selected versioned schema.
 *
 * The schema is explicit so this helper cannot silently guess a contract
 * from an untagged payload.
 */
export function validatePayload<T>(schema: z.ZodType<T>, payload: unknown): T {
    return schema.parse(payload);
}
// Compatibility names for existing UI consumers while they migrate to the
// explicitly versioned DTO names above.
export type {WorkflowV1 as Workflow, WorkflowV1 as NewWorkflow} from "./workflow.js";
export type {ExecutionV1 as Execution, ExecutionV1 as DbExecution} from "./execution.js";
export type {ExecutionLogV1 as ExecutionLog, ExecutionLogV1 as DbExecutionLog} from "./execution-log.js";
export type {DeployedWorkflowV1 as DeployedWorkflow} from "./deployedWorkflow.js";
export interface Vault {
    id: string;
    name: string;
    createdAt?: string | Date;
    updatedAt?: string | Date;
}
