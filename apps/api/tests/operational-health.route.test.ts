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
