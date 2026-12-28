import { createHash, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import type { OperationalHealthReader, OperationalHealthSnapshot } from "@repo/application/api";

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
