import express from "express";
import { createGracefulHttpShutdown } from "./runtime/graceful-http-shutdown.js";
import { createReadinessProbe } from "./runtime/readiness.js";
import type { ErrorRequestHandler } from "express";
import cors from "cors";
import rateLimit from 'express-rate-limit';
import {logger} from "@neuron/shared";
import {publicExecutionRateLimit} from "./schemas/execution-rate-limit.js";
import {
    authenticatedExecutionRateLimit,
    createCorsOptions,
    parseAllowedOrigins,
    payloadTooLargeErrorHandler,
} from "./schemas/api-hardening.js";

import workflowRoutes from "./routes/workflow.routes.js";
import secretRoutes from "./routes/vault.route";
import deploymentRoutes from "./routes/deployment.route";
import executionRoute from "./routes/execution.route";
import workspaceRoute from "./routes/workspace.route";
import { createOrganizationRouter } from "./routes/organization.route.js";
import { createDefaultApiApplicationRuntime, createPostgresOperationalHealthReaderForApplication } from "@repo/application/api";
import { createOperationalHealthRouter } from "./routes/operational-health.route.js";
import { createGitHubAppWebhookRouter } from "./routes/github-app-webhook.route.js";
import { createGitHubAppInstallationProvider } from "./adapters/github-app-installation-provider.js";
import { createGitHubAppInstallationRouter } from "./routes/github-app-installation.route.js";
import { parseOperationalHealthReconciliationThresholds } from "@repo/application/server";
import {credentialSecretReader} from "./adapters/credentialSecretReader.js";
import {
    claimRuntimeExecutionsForReconciliation,
    releaseRuntimeExecutionReconciliationLease,
    renewRuntimeExecutionReconciliationLease,
    updateExecutionStatus,
} from "@neuron/db";
import {createConfiguredWorkflowRuntimeResolver} from "./runtime/workflow-runtime.js";
import {createRuntimeExecutionReconciliationWorker} from "./application/runtime-execution-reconciliation.worker.js";

// Compose the application once per process; infrastructure remains behind the application boundary.
const apiRuntime = await createDefaultApiApplicationRuntime();
const apiApplication = apiRuntime.application;

const runtimeResolver = createConfiguredWorkflowRuntimeResolver();
const runtimeReconciliationWorker = runtimeResolver.list().length > 0
    ? createRuntimeExecutionReconciliationWorker({
        claimBatch: ({batchSize, leaseMs}) => claimRuntimeExecutionsForReconciliation({batchSize, leaseMs}),
        releaseLease: releaseRuntimeExecutionReconciliationLease,
        renewLease: renewRuntimeExecutionReconciliationLease,
        updateExecutionStatus: async (input, workflowId) => {
            const updated = await updateExecutionStatus(input, workflowId);
            return {
                result: updated.result,
                ...(updated.finishedAt instanceof Date ? { finishedAt: updated.finishedAt } : {}),
            };
        },
        runtimeResolver,
        batchSize: Number(process.env.RUNTIME_RECONCILIATION_BATCH_SIZE ?? 25),
        concurrency: Number(process.env.RUNTIME_RECONCILIATION_CONCURRENCY ?? 5),
        leaseMs: Number(process.env.RUNTIME_RECONCILIATION_LEASE_MS ?? 600_000),
        pollIntervalMs: Number(process.env.RUNTIME_RECONCILIATION_POLL_INTERVAL_MS ?? 15_000),
        retryInitialDelayMs: Number(process.env.RUNTIME_RECONCILIATION_RETRY_INITIAL_MS ?? 5_000),
        retryMaxDelayMs: Number(process.env.RUNTIME_RECONCILIATION_RETRY_MAX_MS ?? 300_000),
        supervisor: {
            pollIntervalMs: Number(process.env.RUNTIME_RECONCILIATION_POLL_INTERVAL_MS ?? 15_000),
            retryInitialDelayMs: Number(process.env.RUNTIME_RECONCILIATION_RETRY_INITIAL_MS ?? 5_000),
            retryMaxDelayMs: Number(process.env.RUNTIME_RECONCILIATION_RETRY_MAX_MS ?? 300_000),
        },
    })
    : null;

const app = express();
const readiness = createReadinessProbe();

// Exact-match, fail-closed CORS policy defined in a testable schema seam.
const allowedOrigins = parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS);
app.use(cors(createCorsOptions(allowedOrigins)));

// GitHub signs the exact request bytes. Mount this raw-body endpoint before the JSON parser.\napp.use("/api/v1/github/webhooks", createGitHubAppWebhookRouter({\n    application: apiApplication,\n    secret: process.env.GITHUB_APP_WEBHOOK_SECRET\n}));\n\n// Bound JSON request bodies before they reach any controller. The default is
// deliberately small; override only with a conscious deployment decision.
const JSON_BODY_LIMIT = process.env.JSON_BODY_LIMIT ?? "1mb";
app.use(express.json({ limit: JSON_BODY_LIMIT }));

const saveLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    message: { error: "Too many save requests. Please wait a moment." }
});

app.use('/api/v1/workflows/:id/graph', saveLimiter);

const publicExecutionLimiter = rateLimit(publicExecutionRateLimit);

// Authenticated execution policy is defined alongside the other hardening seams.
const authenticatedExecutionLimiter = rateLimit(authenticatedExecutionRateLimit);

// Mount your routes under paths
// Operational aggregates are available only when both independent deployment
// credentials are configured. Never expose the queue/key inventory publicly.
const operationalHealthToken = process.env.OPERATIONAL_HEALTH_TOKEN;
const activeEncryptionKeyId = process.env.SECRET_ENCRYPTION_ACTIVE_KEY_ID;
if (operationalHealthToken && activeEncryptionKeyId) {
    app.use("/internal/ops", createOperationalHealthRouter({
        reader: createPostgresOperationalHealthReaderForApplication({
            persistence: apiRuntime.persistence,
            activeEncryptionKeyId,
            thresholds: parseOperationalHealthReconciliationThresholds(process.env)
        }),
        token: operationalHealthToken
    }));
} else if (operationalHealthToken || activeEncryptionKeyId) {
    logger.warn("Api", "Operational health endpoint disabled: both OPERATIONAL_HEALTH_TOKEN and SECRET_ENCRYPTION_ACTIVE_KEY_ID are required.");
}

const githubAppInstallationProvider = process.env.GITHUB_APP_ID && process.env.GITHUB_APP_PRIVATE_KEY
    ? createGitHubAppInstallationProvider({
        appId: process.env.GITHUB_APP_ID,
        privateKey: process.env.GITHUB_APP_PRIVATE_KEY
    })
    : null;
app.use("/api/v1/organizations", createGitHubAppInstallationRouter({
    application: apiApplication,
    provider: githubAppInstallationProvider
}));
app.use("/api/v1/organizations", createOrganizationRouter(apiApplication));
app.use("/api/v1/workflows", workflowRoutes);
app.use('/api/v1/workspaces',workspaceRoute);
app.use('/api/v1/secrets', secretRoutes);
app.use('/api/v1/execute/workflow', publicExecutionLimiter);
app.use('/api/v1/execute/workflow', deploymentRoutes);
app.post('/api/v1/executions', authenticatedExecutionLimiter);
app.use('/api/v1/executions', executionRoute);
// app.use('/auth/slack', slackRoutes);


app.use(payloadTooLargeErrorHandler);

const globalErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    const name = err instanceof Error
        ? err.name
        : (err as { name?: string } | null | undefined)?.name ?? typeof err;
    const message = err instanceof Error
        ? err.message
        : (err as { message?: string } | null | undefined)?.message;
    const status = (err as { status?: number } | null | undefined)?.status || 500;

    // Log only bounded fields: the raw/sanitized error object may carry stacks or extra properties.
    logger.error("HttpErrorHandler", "Unhandled request error", undefined, { name, status, message });

    res.status(status).json({
        error: "Internal Server Error",
        message: process.env.NODE_ENV === 'development' ? message : "An unexpected error occurred."
    });
};
app.use(globalErrorHandler);

// Health and orchestrator readiness probes.
app.get("/livez", (_req, res) => res.status(200).json({ status: "alive" }));
app.get("/readyz", (_req, res) => readiness.isReady()
    ? res.status(200).json({ status: "ready" })
    : res.status(503).json({ status: "draining" }));
app.get("/", (_req, res) => res.send("API is running"));

const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
    logger.info("Api", `Server listening on port ${PORT}`);
    if (runtimeReconciliationWorker) {
        void runtimeReconciliationWorker.start().then(snapshot => {
            if (snapshot.status === "failed") {
                logger.error("Api", "Runtime reconciliation worker stopped after a terminal failure", undefined, {
                    lastErrorCode: snapshot.lastErrorCode,
                });
            }
        }).catch(error => logger.error("Api", "Runtime reconciliation worker lifecycle failed", error));
        logger.info("Api", "Provider execution reconciliation worker started");
    }
});

const httpShutdown = createGracefulHttpShutdown(server, {
    timeoutMs: Number(process.env.HTTP_SHUTDOWN_TIMEOUT_MS ?? 15_000),
    onDraining: () => {
        readiness.markDraining();
        logger.info("Api", "HTTP server entering graceful shutdown");
    },
    onClosed: async () => {
        logger.info("Api", "HTTP server closed; stopping background workers");
        await runtimeReconciliationWorker?.stop();
        logger.info("Api", "Background workers stopped; closing owned infrastructure");
        await apiRuntime.close();
        credentialSecretReader.close();
        logger.info("Api", "Owned infrastructure closed");
    }
});
process.on("SIGTERM", () => {
    void httpShutdown.shutdown().catch(error => {
        logger.error("Api", "Graceful shutdown failed", error);
        process.exitCode = 1;
    });
});
process.on("SIGINT", () => {
    void httpShutdown.shutdown().catch(error => {
        logger.error("Api", "Graceful shutdown failed", error);
        process.exitCode = 1;
    });
});

process.on('unhandledRejection', (reason) => {
    const reasonType = reason instanceof Error ? reason.name : typeof reason;
    logger.error("ProcessHandlers", "Unhandled promise rejection; terminating process", undefined, { reasonType });
    // Do not continue serving requests after an unhandled async failure.
    process.stderr.write("", () => {
        process.exit(1);
    });
});

process.on('uncaughtException', (error) => {
    logger.error("ProcessHandlers", "Uncaught exception; terminating process", error);
    // stderr may be async when piped; exit only from the trailing write callback so the fatal log flushes.
    process.stderr.write("", () => {
        process.exit(1);
    });
});
