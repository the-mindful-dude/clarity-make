import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import express from "express";
import { createReadinessProbe } from "../src/runtime/readiness.js";

describe("API readiness probe", () => {
  let server: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    if (server?.listening) {
      const closed = once(server, "close");
      server.close();
      await closed;
    }
    server = undefined;
  });

  it("returns ready before draining and 503 immediately after draining begins", async () => {
    const probe = createReadinessProbe();
    const app = express();
    app.get("/readyz", (_request, response) => {
      if (!probe.isReady()) return response.status(503).json({ status: "draining" });
      return response.status(200).json({ status: "ready" });
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected an ephemeral TCP listener.");
    const url = `http://127.0.0.1:${address.port}/readyz`;

    const ready = await fetch(url);
    expect(ready.status).toBe(200);
    await expect(ready.json()).resolves.toEqual({ status: "ready" });

    probe.markDraining();
    const draining = await fetch(url);
    expect(draining.status).toBe(503);
    await expect(draining.json()).resolves.toEqual({ status: "draining" });
    expect(probe.isReady()).toBe(false);
  });
});
