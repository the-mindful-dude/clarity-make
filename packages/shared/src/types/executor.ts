export type ExecutionSignal =
    | "success"
    | "error"
    | "timeout"
    | "retry_exhausted"
    | "manual";

export interface NormalizedExecutionPolicy {
    retryEnabled: boolean;
    retryAttempts: number;
    retryDelayMs: number;
    retryStrategy: "fixed" | "exponential";

    timeoutEnabled: boolean;
    timeoutMs?: number;

    runAsynchronously: boolean;

    continueOnError: boolean;
    fallbackNodeId?: string;

    // Planned policy fields (per RT-01.2 decision) — now implemented
    cacheEnabled: boolean;
    cacheTtlMs: number;
    cacheKey?: string;

    rateLimitEnabled: boolean;
    rateLimitMaxPerSecond: number;

    concurrencyLimit: number;

    asyncDetach: boolean;

    loggingEnabled: boolean;
    loggingLevel?: "minimal" | "verbose";
}