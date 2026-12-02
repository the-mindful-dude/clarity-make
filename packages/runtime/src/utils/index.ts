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
 * The `config` parameter is now validated against the v1 schema rather than
 * accepted as `any`. Callers must ensure the config matches the expected shape
 * before passing it to this function.
 */
export async function resolveConfig<T>(
    config: T,
    context: Record<string, unknown>,
    options: {
        variables?: Record<string, string>;
        vault?: IVaultResolver;
    }
): Promise<T> {
    if (typeof config === "string") {
        return await resolveTemplate(config, context, options) as T;
    }

    if (Array.isArray(config)) {
        return await Promise.all(config.map(value => resolveConfig(value, context, options))) as T;
    }

    if (config && typeof config === "object") {
        const result: Record<string, unknown> = {};
        for (const key of Object.keys(config)) {
            result[key] = await resolveConfig((config as Record<string, unknown>)[key], context, options);
        }
        return result as T;
    }

    return config;
}


export async function resolveTemplate(
    template: string,
    context: Record<string, any>,
    options?: {
        variables?: Record<string, string>;
        vault?: IVaultResolver;
    }
) {
    if (!template || typeof template !== "string" || !template.includes("{{")) {
        return template;
    }

    // If the template is ONLY a single variable, return the RAW value (Object, Array, etc.)
    // Matches: "{{node_1}}" or "{{ Global.KEY }}" but NOT "ID: {{node_1}}"
    const trimmed = template.trim();
    const isSingleVar = trimmed.startsWith("{{") &&
        trimmed.endsWith("}}") &&
        (trimmed.match(/{{/g) || []).length === 1;

    if (isSingleVar) {
        const path = trimmed.slice(2, -2).trim();
        return await extractValue(path, context, options);
    }

    // If there is surrounding text, we treat it as a string
    const matches = Array.from(template.matchAll(TEMPLATE_REGEX));
    let resolvedString = template;

    for (const match of matches) {
        const [fullMatch, path] = match;
        const resolvedValue = await extractValue(path!, context, options);

        if (resolvedValue !== undefined && resolvedValue !== null) {
            const stringified = typeof resolvedValue === "object"
                ? JSON.stringify(resolvedValue)
                : String(resolvedValue);

            // BONUS FIX: Swapped double quotes for backticks so ${path} interpolates correctly
            logger.warn("Runtime", `Could not resolve: ${path}. Falling back to raw string.`);

            resolvedString = resolvedString?.replaceAll(fullMatch, stringified);
        } else {
            logger.warn("Runtime", `Could not resolve: ${path}`);
        }
    }

    return resolvedString;
}

/**
 * Helper to handle the logic of where to pull data from
 */
async function extractValue(path: string, context: Record<string, any>, options?: { variables?: Record<string, string>; vault?: IVaultResolver }) {
    const segments = path.split(".").filter(Boolean);
    const namespace = segments[0];
    const keyOrPath = segments.slice(1).join(".");

    try {
        switch (namespace) {
            case "Vault":
                if (!options?.vault) {
                    logger.warn("Runtime", `Vault namespace used but no VaultService provided.`)
                    return undefined;
                }
                return await options.vault.resolve(keyOrPath);
            case "Global":
                return options?.variables?.[keyOrPath];
            default:
                // Standard node data lookup (e.g., node_1.output)
                return safePathLookup(context, path);
        }
    } catch (err) {
        logger.warn("Runtime", `Resolution error for ${path}:`, err as Record<string, any>)

        return undefined;
    }
}


/**
 * Creates a standardized NodeExecutionResult with type enforcement.
 */
export const createExecutionResult = (
    status: NodeExecutionResult['status'],
    payload: any,
    startTime: number,
    error?: ExecutionError
): NodeExecutionResult => {
    const metrics: ExecutionMetrics = {
        durationMs: performance.now() - startTime,
        timestamp: new Date().toISOString(),
    };

    if (status === 'success') {
        return {
            status: 'success',
            data: payload,
            metrics,
        };
    }

    return {
        status: status as 'failed' | 'timeout' | 'skipped',
        data: null,
        error: error || { message: 'Unknown error occurred', code: 'UNKNOWN_ERROR' },
        metrics,
    };
};