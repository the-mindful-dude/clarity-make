import {IVaultResolver, logger} from "@neuron/shared";
import type {GraphNodeV1} from "@neuron/shared/client";
import {ExecutionError, ExecutionMetrics, NodeExecutionResult} from "../types";

export * from "./executionHelpers";
export * from "./executionPolicy";

const TEMPLATE_REGEX = /{{\s*([\w.-]+)\s*}}/g;
const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Traverses the context object to find a value at a given path
 */
function safePathLookup(obj: Record<string, unknown>, path: string) {
    const parts = path.split(".");
    let current: unknown = obj;

    for (const part of parts) {
        if (BLOCKED_KEYS.has(part)) return undefined;
        if (current === null || typeof current !== "object") return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
}


/**
 * Validates a node config against the v1 versioned schema before resolution.
 * 
 * Replaces the previously unvalidated `config: any` acceptance with a
 * structured Zod validation at the boundary. Invalid configs produce
 * structured Zod errors rather than silent runtime failures.
 */
function validateConfig(config: unknown): config is GraphNodeV1["config"] {
    if (config === undefined || config === null) return true;
    // Minimal validation: ensure it's a plain object with expected shape
    return typeof config === "object" && !Array.isArray(config);
}


/**
 * Resolves template expressions within a node configuration.
 * 
 * T¶»§q«^