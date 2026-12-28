import type { CorsOptions } from "cors";
import type { ErrorRequestHandler } from "express";
import type { Options } from "express-rate-limit";

/**
 * Parse the comma-separated CORS allowlist. Whitespace and empty entries are
 * ignored; an empty or missing value yields an empty set, which fails closed.
 */
export function parseAllowedOrigins(raw: string | undefined): Set<string> {
    return new Set(
        (raw ?? "")
            .split(",")
            .map((origin) => origin.trim())
            .filter((origin) => origin.length > 0),
    );
}

/**
 * Exact-match origin validator. Only a configured origin is reflected back to
 * the browser; everything else resolves to `false`, which makes the `cors`
 * middleware omit Access-Control-Allow-Origin entirely.
 */
export function createCorsOriginValidator(
    allowedOrigins: ReadonlySet<string>,
): (
    origin: string | undefined,
    callback: (error: Error | null, allowed?: string | false) => void,
) => void {
    return (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
            callback(null, origin || false);
            return;
        }
        callback(null, false);
    };
}

export function createCorsOptions(allowedOrigins: ReadonlySet<string>): CorsOptions {
    return { origin: createCorsOriginValidator(allowedOrigins) };
}

export const REQUEST_BODY_TOO_LARGE_MESSAGE = "Request body too large";

/** Only body-parser's oversized-payload error is rewritten. */
export function isPayloadTooLargeError(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        "type" in error &&
        (error as { type?: unknown }).type === "entity.too.large"
    );
}

/**
 * Error middleware dedicated to oversized JSON bodies. All other errors are
 * forwarded untouched to the existing global error handler.
 */
export const payloadTooLargeErrorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (!isPayloadTooLargeError(error)) {
        next(error);
        return;
    }

    res.status(413).json({ error: REQUEST_BODY_TOO_LARGE_MESSAGE });
};

/**
 * Fixed window for authenticated execution creation, independent of the
 * public route (D-11). Header emission stays off so frozen success-response
 * shapes are unchanged; only an exceeded window produces a structured 429.
 */
export const authenticatedExecutionRateLimit: Partial<Options> = {
    windowMs: 60_000,
    max: 120,
    message: { error: "Too many execution requests. Please wait a moment." },
    legacyHeaders: false,
    standardHeaders: false,
};

/** D-19 quota applied to every request on the frozen public execution route. */
export const PUBLIC_EXECUTION_WINDOW_MS = 60_000;
export const PUBLIC_EXECUTION_MAX_PER_DEPLOYMENT = 60;

/**
 * Second quota dimension for public execution. Buckets are keyed by deployment
 * id rather than IP, so one deployment cannot be flooded by many clients while
 * the route-level per-IP limiter stays independent (D-11/D-19). Header emission
 * is disabled so frozen success-response shapes are unchanged.
 */
export const perDeploymentExecutionRateLimit: Partial<Options> = {
    windowMs: PUBLIC_EXECUTION_WINDOW_MS,
    max: PUBLIC_EXECUTION_MAX_PER_DEPLOYMENT,
    message: { error: "Too many execution requests. Please wait a moment." },
    legacyHeaders: false,
    standardHeaders: false,
    keyGenerator: (req: any) => {
        const deploymentId = req?.params?.deploymentId;
        if (typeof deploymentId === "string" && deploymentId.length > 0) {
            return `deployment:${deploymentId}`;
        }
        return `deployment:${req?.originalUrl ?? "unknown"}`;
    },
};

/** Structured audit record for an authorized public execution. Never holds credentials. */
export interface PublicExecutionAuditEvent {
    event: "public_execution";
    deploymentId: string;
    workflowId: string | null;
    executionId: string | null;
    clientIp: string;
    occurredAt: string;
}

/** Builds an audit record from identifiers only; request data is never copied in. */
export function buildPublicExecutionAuditEvent(input: {
    deploymentId: string;
    workflowId?: string | null;
    executionId?: string | null;
    clientIp?: string | null;
    occurredAt?: string;
}): PublicExecutionAuditEvent {
    return {
        event: "public_execution",
        deploymentId: input.deploymentId,
        workflowId: input.workflowId ?? null,
        executionId: input.executionId ?? null,
        clientIp: input.clientIp ?? "unknown",
        occurredAt: input.occurredAt ?? new Date().toISOString(),
    };
}

/** Best-effort client identifier for audit and lockout bucketing, not an auth input. */
export function getClientIp(req: { ip?: string; socket?: { remoteAddress?: string } }): string {
    return req?.ip ?? req?.socket?.remoteAddress ?? "unknown";
}

export interface PrivateAuthLockout {
    isLocked(key: string): boolean;
    recordFailure(key: string): void;
    clear(key: string): void;
}

/** Five failed private-key attempts in one minute lock the deployment/IP bucket. */
export const PRIVATE_AUTH_LOCKOUT_THRESHOLD = 5;
export const PRIVATE_AUTH_LOCKOUT_WINDOW_MS = 60_000;
const LOCKOUT_MAX_KEYS = 10_000;

/**
 * Process-local lockout for failed private-key attempts. Both the failure count
 * and the key set are bounded and expire within one fixed window. A shared store
 * is required for multi-instance deployments (accepted residual, T-106/T-107).
 */
export function createPrivateAuthLockout(
    threshold: number = PRIVATE_AUTH_LOCKOUT_THRESHOLD,
    windowMs: number = PRIVATE_AUTH_LOCKOUT_WINDOW_MS,
): PrivateAuthLockout {
    const failures = new Map<string, { count: number; expiresAt: number }>();

    const prune = (now: number): void => {
        for (const [key, entry] of failures) {
            if (entry.expiresAt <= now) failures.delete(key);
        }
    };

    return {
        isLocked(key) {
            const now = Date.now();
            prune(now);
            const entry = failures.get(key);
            return entry !== undefined && entry.count >= threshold && entry.expiresAt > now;
        },
        recordFailure(key) {
            const now = Date.now();
            prune(now);
            if (failures.size >= LOCKOUT_MAX_KEYS && !failures.has(key)) {
                const oldest = failures.keys().next().value;
                if (oldest !== undefined) failures.delete(oldest);
            }
            const entry = failures.get(key);
            if (entry) {
                entry.count += 1;
                entry.expiresAt = now + windowMs;
            } else {
                failures.set(key, { count: 1, expiresAt: now + windowMs });
            }
        },
        clear(key) {
            failures.delete(key);
        },
    };
}
