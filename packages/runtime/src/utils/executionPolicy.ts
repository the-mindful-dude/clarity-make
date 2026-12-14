import { BaseNode, BaseNodeConfig } from "@neuron/shared";
import { NormalizedExecutionPolicy } from "@neuron/shared";

export function normalizeExecutionPolicy(config?: BaseNodeConfig | BaseNode): NormalizedExecutionPolicy {
    const nodeConfig: BaseNodeConfig | undefined = config && "config" in config
        ? (config as BaseNode).config
        : config as BaseNodeConfig | undefined;
    const exec = nodeConfig?.executionConfig;

    return {
        retryEnabled: exec?.retry?.enabled ?? false,
        retryAttempts: exec?.retry?.enabled ? exec.retry.maxAttempts : 1,
        retryDelayMs: exec?.retry?.delayMs ?? 0,
        retryStrategy: exec?.retry?.strategy ?? "fixed",

        timeoutEnabled: exec?.timeout?.enabled ?? false,
        timeoutMs: exec?.timeout?.enabled ? exec.timeout.durationMs : undefined,

        runAsynchronously: exec?.async?.enabled ?? false,

        continueOnError: exec?.errorHandling?.continueOnError ?? false,
        fallbackNodeId: exec?.errorHandling?.fallbackNodeId,

        // Planned policy fields (per RT-01.2 decision) — now implemented
        cacheEnabled: exec?.cache?.enabled ?? false,
        cacheTtlMs: exec?.cache?.ttlMs ?? 300000,
        cacheKey: exec?.cache?.key,

        rateLimitEnabled: exec?.rateLimit?.enabled ?? false,
        rateLimitMaxPerSecond: exec?.rateLimit?.maxPerSecond ?? 10,

        concurrencyLimit: exec?.concurrency?.limit ?? 1,

        asyncDetach: exec?.async?.detach ?? false,

        loggingEnabled: exec?.logging?.enabled ?? false,
        loggingLevel: exec?.logging?.level ?? "minimal",
    };
}