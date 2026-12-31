import { createHash, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import type { OperationalHealthReader, OperationalHealthSnapshot } from "@repo/application/api";

function metricLabel(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}

function appendAggregateMetrics(lines: string[], prefix: string, values: object): void {
  for (const [field, value] of Object.entries(values)) {
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const metric = prefix + field.replace(/[A-Z]/g, letter => "_" + letter.toLowerCase());
    lines.push("# HELP " + metric + " Aggregate operational count or age in milliseconds.");
    lines.push("# TYPE " + metric + " gauge");
    lines.push(metric + " " + value);
  }
}

/** Render a bounded-cardinality Prometheus exposition using application-owned signal labels. */
function renderOperationalHealthMetrics(snapshot: OperationalHealthSnapshot): string {
  const lines = [
    "# HELP clarity_operational_health_status Whether the latest aggregate health sample is healthy (1) or degraded (0).",
    "# TYPE clarity_operational_health_status gauge",
    "clarity_operational_health_status " + (snapshot.status === "healthy" ? 1 : 0),
    "# HELP clarity_operational_health_last_sample_timestamp_seconds Unix timestamp of the latest successful health sample.",
    "# TYPE clarity_operational_health_last_sample_timestamp_seconds gauge",
    "clarity_operational_health_last_sample_timestamp_seconds " + (Date.parse(snapshot.sampledAt) / 1000),
    "# HELP clarity_operational_health_signal_observed Observed value for each active operational health signal.",
    "# TYPE clarity_operational_health_signal_observed gauge",
    "# HELP clarity_operational_health_signal_threshold Configured threshold for each active operational health signal.",
    "# TYPE clarity_operational_health_signal_threshold gauge"
  ];
  appendAggregateMetrics(lines, "clarity_event_outbox_", snapshot.eventOutbox);
  appendAggregateMetrics(lines, "clarity_invitation_delivery_", snapshot.invitationDelivery);
  appendAggregateMetrics(lines, "clarity_projection_rebuild_", snapshot.projectionRebuild);
  if (snapshot.invitationDeliveryKeyRotation) {
    appendAggregateMetrics(lines, "clarity_invitation_key_rotation_", snapshot.invitationDeliveryKeyRotation);
  }
  if (snapshot.legacySecretEncryption) {
    appendAggregateMetrics(lines, "clarity_legacy_secret_encryption_", snapshot.legacySecretEncryption);
  }
  if (snapshot.runtimeExecutionReconciliation) {
    appendAggregateMetrics(lines, "clarity_runtime_execution_reconciliation_", snapshot.runtimeExecutionReconciliation);
  }
  for (const signal of snapshot.signals) {
    const labels = 'component="' + metricLabel(signal.component) + '",code="' +
      metricLabel(signal.code) + '",severity="' + signal.severity + '"';
    lines.push("clarity_operational_health_signal_observed{" + labels + "} " + signal.observed);
    lines.push("clarity_operational_health_signal_threshold{" + labels + "} " + signal.threshold);
  }
  return lines.join("\n") + "\n";
}

export interface OperationalHealthRouterOptions {
  readonly reader: OperationalHealthReader;
  /** Dedicated high-entropy secret; never reuse an end-user access token. */
  readonly token: string;
}

function matchesToken(expected: string, authorization: string | undefined): boolean {
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) return false;
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  const suppliedDigest = createHash("sha256").update(match[1], "utf8").digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}

/**
 * Internal aggregate-only health endpoint. Authentication is independent from
 * user sessions and the response never includes tenant-level or secret data.
 */
export function createOperationalHealthRouter(options: OperationalHealthRouterOptions): Router {
  if (typeof options.token !== "string" || options.token.length < 32 || options.token.trim() !== options.token) {
    throw new RangeError("Operational health requires a dedicated token of at least 32 characters.");
  }
  if (!options.reader || typeof options.reader.read !== "function") {
    throw new TypeError("Operational health requires a valid health reader.");
  }

  const router = Router();
  router.use(rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: "OPS_RATE_LIMITED", message: "Too many operations health requests." } }
  }));
  router.get("/health", async (request, response) => {
    response.setHeader("Cache-Control", "no-store, max-age=0");
    response.setHeader("Pragma", "no-cache");

    if (!matchesToken(options.token, request.header("authorization"))) {
      response.setHeader("WWW-Authenticate", "Bearer");
      return response.status(401).json({
        error: { code: "OPS_CREDENTIALS_INVALID", message: "Valid operations credentials are required." }
      });
    }

    const result = await options.reader.read();
    if (!result.ok) {
      return response.status(503).json({
        error: { code: "OPERATIONAL_HEALTH_UNAVAILABLE", message: "Operational health is temporarily unavailable." }
      });
    }

    return response.status(200).json({ data: result.value });
  });

  router.get("/metrics", async (request, response) => {
    response.setHeader("Cache-Control", "no-store, max-age=0");
    response.setHeader("Pragma", "no-cache");
    if (!matchesToken(options.token, request.header("authorization"))) {
      response.setHeader("WWW-Authenticate", "Bearer");
      return response.status(401).json({
        error: { code: "OPS_CREDENTIALS_INVALID", message: "Valid operations credentials are required." }
      });
    }
    const result = await options.reader.read();
    if (!result.ok) {
      return response.status(503).json({
        error: { code: "OPERATIONAL_HEALTH_UNAVAILABLE", message: "Operational health is temporarily unavailable." }
      });
    }
    response.status(200);
    response.type("text/plain; version=0.0.4; charset=utf-8");
    return response.send(renderOperationalHealthMetrics(result.value));
  });
  return router;
}
