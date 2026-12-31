import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { success, failure } from "@repo/core/client";
import type { OperationalHealthReader, OperationalHealthSnapshot } from "@repo/application/api";
import { createOperationalHealthRouter } from "../src/routes/operational-health.route.js";

const token = "ops-health-test-token-with-at-least-32-characters";

describe("authenticated operational health route", () => {
  let server: ReturnType<typeof createServer> | undefined;

  async function withServer(reader: OperationalHealthReader, run: (url: string) => Promise<void>) {
    const app = express();
    app.use("/internal/ops", createOperationalHealthRouter({ reader, token }));
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected an ephemeral TCP listener.");
    await run(`http://127.0.0.1:${address.port}/internal/ops/health`);
  }

  afterEach(async () => {
    if (server?.listening) {
      const closed = once(server, "close");
      server.close();
      await closed;
    }
    server = undefined;
  });

  it("requires a dedicated bearer credential and disables caching", async () => {
    const read = vi.fn(async () => success({ status: "healthy" } as OperationalHealthSnapshot));
    await withServer({ read } as OperationalHealthReader, async url => {
      const missing = await fetch(url);
      expect(missing.status).toBe(401);
      expect(missing.headers.get("www-authenticate")).toBe("Bearer");
      const invalid = await fetch(url, { headers: { authorization: "Bearer wrong-token" } });
      expect(invalid.status).toBe(401);
      expect(invalid.headers.get("cache-control")).toContain("no-store");
    });
    expect(read).not.toHaveBeenCalled();
  });

  it("returns aggregate health only after successful authentication", async () => {
    const snapshot = { status: "degraded", signals: [{ code: "INVITATION_KEY_ROTATION_LEASED_HISTORICAL_KEYS" }] } as OperationalHealthSnapshot;
    const read = vi.fn(async () => success(snapshot));
    await withServer({ read } as OperationalHealthReader, async url => {
      const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ data: snapshot });
    });
    expect(read).toHaveBeenCalledOnce();
  });

  it("normalizes reader failures and never returns persistence details", async () => {
    const read = vi.fn(async () => failure({
      code: "OPERATIONAL_HEALTH_UNAVAILABLE",
      message: "private database connection string",
      retryable: true
    }));
    await withServer({ read } as unknown as OperationalHealthReader, async url => {
      const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
      expect(response.status).toBe(503);
      const body = await response.text();
      expect(body).toContain("OPERATIONAL_HEALTH_UNAVAILABLE");
      expect(body).not.toContain("private database connection string");
    });
  });


  it("exposes authenticated Prometheus metrics with bounded signal labels", async () => {
    const snapshot = {
      status: "degraded",
      sampledAt: "2026-12-28T12:00:00.000Z",
      eventOutbox: { pendingCount: 12, failedCount: 1 }, invitationDelivery: { pendingCount: 4 }, projectionRebuild: { runningCount: 2 },
      runtimeExecutionReconciliation: { dueCount: 8, oldestDueAgeMs: 120000, cleanupRequiredCount: 3, cleanupRetryingCount: 2, cleanupMaxFailureCount: 6, oldestCleanupAgeMs: 900000 },
      signals: [{ component: "runtimeExecutionReconciliation", code: "RUNTIME_RECONCILIATION_FAILURE_DEPTH", severity: "critical", observed: 7, threshold: 5 }]
    } as OperationalHealthSnapshot;
    const read = vi.fn(async () => success(snapshot));
    await withServer({ read } as OperationalHealthReader, async healthUrl => {
      const url = healthUrl.replace("/health", "/metrics");
      const denied = await fetch(url);
      expect(denied.status).toBe(401);
      const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/plain");
      expect(response.headers.get("cache-control")).toContain("no-store");
      const body = await response.text();
      expect(body).toContain("clarity_operational_health_status 0");
      expect(body).toContain("clarity_event_outbox_pending_count 12");
      expect(body).toContain("clarity_runtime_execution_reconciliation_due_count 8");
      expect(body).toContain("clarity_runtime_execution_reconciliation_cleanup_required_count 3");
      expect(body).toContain("clarity_runtime_execution_reconciliation_cleanup_retrying_count 2");
      expect(body).toContain("clarity_runtime_execution_reconciliation_cleanup_max_failure_count 6");
      expect(body).toContain("clarity_runtime_execution_reconciliation_oldest_cleanup_age_ms 900000");
      expect(body).toContain('clarity_operational_health_signal_observed{component="runtimeExecutionReconciliation",code="RUNTIME_RECONCILIATION_FAILURE_DEPTH",severity="critical"} 7');
      expect(body).toContain('clarity_operational_health_signal_threshold{component="runtimeExecutionReconciliation",code="RUNTIME_RECONCILIATION_FAILURE_DEPTH",severity="critical"} 5');
      expect(body).not.toContain("executionId");
    });
    expect(read).toHaveBeenCalledOnce();
  });

  it("normalizes metrics reader failures without exposing adapter details", async () => {
    const read = vi.fn(async () => failure({ code: "DB_DOWN", message: "private database connection string", retryable: true }));
    await withServer({ read } as unknown as OperationalHealthReader, async healthUrl => {
      const response = await fetch(healthUrl.replace("/health", "/metrics"), { headers: { authorization: `Bearer ${token}` } });
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain("private database connection string");
    });
  });

  it("rejects weak deployment credentials during route construction", () => {
    expect(() => createOperationalHealthRouter({
      token: "too-short",
      reader: { read: vi.fn() } as unknown as OperationalHealthReader
    })).toThrow(/at least 32 characters/);
  });
  it("rate limits credential attempts before the health reader is invoked", async () => {
    const read = vi.fn(async () => success({ status: "healthy" } as OperationalHealthSnapshot));
    await withServer({ read } as OperationalHealthReader, async url => {
      let last: Response | undefined;
      for (let attempt = 0; attempt < 31; attempt += 1) {
        last = await fetch(url, { headers: { authorization: "Bearer invalid-credential" } });
      }
      expect(last?.status).toBe(429);
      expect(
        last?.headers.get("ratelimit") ??
        last?.headers.get("ratelimit-policy") ??
        last?.headers.get("retry-after")
      ).toBeTruthy();
    });
    expect(read).not.toHaveBeenCalled();
  });

});
