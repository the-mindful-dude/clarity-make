import { createWorkflowRuntimeResolver, createXironHttpAdapter } from "@repo/application/api";

/**
 * Resolves only explicitly configured providers. An incomplete provider
 * configuration intentionally produces an empty registry so pinned executions
 * fail closed instead of silently selecting the legacy graph executor.
 */
export function createConfiguredWorkflowRuntimeResolver(
    environment: Record<string, string | undefined> = process.env,
) {
    const providerId = environment.WORKFLOW_RUNTIME_PROVIDER_ID?.trim();
    if (providerId !== "xiron") return createWorkflowRuntimeResolver([]);

    const baseUrl = environment.XIRON_RUNTIME_BASE_URL?.trim();
    const token = environment.XIRON_RUNTIME_TOKEN?.trim();
    if (!baseUrl || !token) return createWorkflowRuntimeResolver([]);

    return createWorkflowRuntimeResolver([
        createXironHttpAdapter({ baseUrl, token }),
    ]);
}
