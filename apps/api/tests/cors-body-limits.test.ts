import { once } from "node:events";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { describe, expect, it, vi } from "vitest";
import {
    authenticatedExecutionRateLimit,
    createCorsOptions,
    createCorsOriginValidator,
    isPayloadTooLargeError,
    parseAllowedOrigins,
    payloadTooLargeErrorHandler,
    REQUEST_BODY_TOO_LARGE_MESSAGE,
} from "../src/schemas/api-hardening";
import { publicExecutionRateLimit } from "../src/schemas/execution-rate-limit";

const INDEX_TS = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const ENV_EXAMPLE = fileURLToPath(new URL("../../../.env.example", import.meta.url));

function makeCorsRequest(origin?: string): any {
    return {
        method: "GET",
        headers: origin === undefined ? {} : { origin },
    };
}

function makeHeaderResponse(): any {
    const headers: Record<string, string> = {};
    return {
        headers,
        statusCode: 200,
        setHeader(name: string, value: string | number) {
            headers[name.toLowerCase()] = String(value);
            return this;
        },
        getHeader(name: string) {
            return headers[name.toLowerCase()];
        },
        end() {
            return this;
        },
    };
}

function invokeCors(origin: string | undefined, allowlist: string) {
    const middleware = cors(createCorsOptions(parseAllowedOrigins(allowlist)));
    const response = makeHeaderResponse();
    const next = vi.fn();
    middleware(makeCorsRequest(origin), response, next);
    return { response, next };
}

function makeJsonResponse(): any {
    return {
        statusCode: 200,
        body: undefined as unknown,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: unknown) {
            this.body = payload;
            return this;
        },
    };
}

function makeRateRequest(): any {
    return {
        ip: "203.0.113.10",
        method: "POST",
        originalUrl: "/api/v1/executions",
        headers: {},
        app: {
            get(setting: string) {
                return setting === "trust proxy" ? false : undefined;
            },
        },
    };
}

function makeRateResponse(): any {
    return {
        statusCode: 200,
        body: undefined as unknown,
        headersSent: false,
        writableEnded: false,
        headers: {} as Record<string, string>,
        setHeader(name: string, value: string | number) {
            this.headers[name.toLowerCase()] = String(value);
            return this;
        },
        getHeader(name: string) {
            return this.headers[name.toLowerCase()];
        },
        append() {
            return this;
        },
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        send(body: unknown) {
            this.body = body;
            this.writableEnded = true;
            return this;
        },
        json(body: unknown) {
            this.body = body;
            this.writableEnded = true;
            return this;
        },
    };
}

async function withServer(
    app: express.Express,
    exercise: (port: number) => Promise<void>,
): Promise<void> {
    const server = app.listen(0);
    await once(server, "listening");
    try {
        await exercise((server.address() as AddressInfo).port);
    } finally {
        server.close();
        await once(server, "close");
    }
}

describe("CORS allowlist behavior", () => {
    it("reflects an exact allowlisted origin through the real cors middleware", () => {
        const { response, next } = invokeCors(
            "https://app.example.com",
            "https://app.example.com, https://admin.example.com",
        );

        expect(response.headers["access-control-allow-origin"]).toBe("https://app.example.com");
        expect(next).toHaveBeenCalledTimes(1);
        expect(next.mock.calls[0][0]).toBeUndefined();
    });

    it("omits ACAO for disallowed, lookalike, and missing origins", () => {
        for (const origin of [
            "https://evil.example.com",
            "https://app.example.com.attacker.test",
            undefined,
        ]) {
            const { response, next } = invokeCors(origin, "https://app.example.com");

            expect(response.headers["access-control-allow-origin"]).toBeUndefined();
            expect(next).toHaveBeenCalledTimes(1);
            expect(next.mock.calls[0][0]).toBeFalsy();
        }
    });

    it("fails closed when the environment allowlist is empty or absent", () => {
        expect(parseAllowedOrigins(undefined)).toEqual(new Set());
        expect(parseAllowedOrigins("  , , ")).toEqual(new Set());
        expect(
            parseAllowedOrigins(" https://a.test , , https://b.test , https://a.test "),
        ).toEqual(new Set(["https://a.test", "https://b.test"]));

        const callback = vi.fn();
        createCorsOriginValidator(parseAllowedOrigins(undefined))("https://a.test", callback);

        expect(callback).toHaveBeenCalledWith(null, false);
    });

    it("validates exact membership directly, so an inverted check is detectable", () => {
        const validator = createCorsOriginValidator(new Set(["https://allowed.test"]));
        const allowed = vi.fn();
        const rejected = vi.fn();

        validator("https://allowed.test", allowed);
        validator("https://allowed.test.evil.test", rejected);

        expect(allowed).toHaveBeenCalledWith(null, "https://allowed.test");
        expect(rejected).toHaveBeenCalledWith(null, false);
    });
});

describe("oversized JSON body behavior", () => {
    it("rewrites only body-parser's entity.too.large error", () => {
        expect(isPayloadTooLargeError({ type: "entity.too.large" })).toBe(true);
        expect(isPayloadTooLargeError({ status: 413, statusCode: 413 })).toBe(false);
        expect(isPayloadTooLargeError({ type: "entity.parse.failed", status: 413 })).toBe(false);
        expect(isPayloadTooLargeError(null)).toBe(false);

        const response = makeJsonResponse();
        const next = vi.fn();
        payloadTooLargeErrorHandler({ type: "entity.too.large" }, {} as any, response, next);

        expect(response.statusCode).toBe(413);
        expect(response.body).toEqual({ error: REQUEST_BODY_TOO_LARGE_MESSAGE });
        expect(next).not.toHaveBeenCalled();
    });

    it("forwards other 413-status errors untouched to the global handler", () => {
        const error = { status: 413, statusCode: 413, type: "entity.parse.failed" };
        const response = makeJsonResponse();
        const next = vi.fn();

        payloadTooLargeErrorHandler(error, {} as any, response, next);

        expect(next).toHaveBeenCalledWith(error);
        expect(response.statusCode).toBe(200);
        expect(response.body).toBeUndefined();
    });

    it("emits the structured body for a real express.json overflow and leaves small bodies alone", async () => {
        const app = express();
        app.use(express.json({ limit: 64 }));
        app.post("/body", (_req, res) => {
            res.status(200).json({ ok: true });
        });
        app.use(payloadTooLargeErrorHandler);

        await withServer(app, async (port) => {
            const url = `http://127.0.0.1:${port}/body`;
            const oversized = await fetch(url, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ data: "x".repeat(512) }),
            });

            expect(oversized.status).toBe(413);
            expect(await oversized.json()).toEqual({ error: REQUEST_BODY_TOO_LARGE_MESSAGE });

            const accepted = await fetch(url, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ data: "ok" }),
            });

            expect(accepted.status).toBe(200);
            expect(await accepted.json()).toEqual({ ok: true });
        });
    });
});

describe("authenticated execution limiter behavior", () => {
    it("uses a bounded window with no success-shape headers", () => {
        expect(authenticatedExecutionRateLimit.windowMs).toBe(60_000);
        expect(authenticatedExecutionRateLimit.max).toBeGreaterThan(0);
        expect(authenticatedExecutionRateLimit.max).toBeLessThanOrEqual(120);
        expect(authenticatedExecutionRateLimit.legacyHeaders).toBe(false);
        expect(authenticatedExecutionRateLimit.standardHeaders).toBe(false);
        expect(
            (authenticatedExecutionRateLimit.message as { error?: string }).error,
        ).toEqual(expect.any(String));
    });

    it("exhausts the configured window and rejects the next request with a structured 429", async () => {
        const limiter = rateLimit(authenticatedExecutionRateLimit);
        const max = authenticatedExecutionRateLimit.max as number;
        let allowed = 0;

        for (let index = 0; index < max; index += 1) {
            const next = vi.fn();
            const response = makeRateResponse();
            await limiter(makeRateRequest(), response, next);

            if (next.mock.calls.length === 1) allowed += 1;
            expect(response.headers).toEqual({});
            expect(response.statusCode).toBe(200);
        }

        const blockedNext = vi.fn();
        const blockedResponse = makeRateResponse();
        await limiter(makeRateRequest(), blockedResponse, blockedNext);

        expect(allowed).toBe(max);
        expect(blockedNext).not.toHaveBeenCalled();
        expect(blockedResponse.statusCode).toBe(429);
        expect(blockedResponse.body).toEqual(authenticatedExecutionRateLimit.message);
    });

    it("leaves the D-11 public limiter policy intact", () => {
        expect(publicExecutionRateLimit.windowMs).toBe(60_000);
        expect(publicExecutionRateLimit.max).toBe(60);
        expect(publicExecutionRateLimit.legacyHeaders).toBe(false);
        expect(publicExecutionRateLimit.standardHeaders).toBe(false);
    });
});

describe("wiring and environment documentation", () => {
    it("uses the extracted seams and keeps the public mount order", () => {
        const source = readFileSync(INDEX_TS, "utf8");

        expect(source).toContain("parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS)");
        expect(source).toContain("cors(createCorsOptions(allowedOrigins))");
        expect(source).toContain("app.use(payloadTooLargeErrorHandler)");
        expect(source).toContain("rateLimit(authenticatedExecutionRateLimit)");
        expect(source).toContain("app.post('/api/v1/executions', authenticatedExecutionLimiter)");
        expect(source).not.toMatch(/origin\s*:\s*["']\*["']/);

        const publicMount = source.indexOf("app.use('/api/v1/execute/workflow', publicExecutionLimiter)");
        const deploymentMount = source.indexOf("app.use('/api/v1/execute/workflow', deploymentRoutes)");
        expect(publicMount).toBeGreaterThan(-1);
        expect(deploymentMount).toBeGreaterThan(-1);
        expect(publicMount).toBeLessThan(deploymentMount);
    });

    it("documents the hardening env vars without wildcard values", () => {
        const env = readFileSync(ENV_EXAMPLE, "utf8");

        expect(env).toMatch(/^CORS_ALLOWED_ORIGINS=/m);
        expect(env).toMatch(/^JSON_BODY_LIMIT=/m);
        expect(env).not.toMatch(/CORS_ALLOWED_ORIGINS\s*=\s*\*/);
    });
});
