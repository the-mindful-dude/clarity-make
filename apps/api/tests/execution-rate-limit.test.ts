import { once } from "node:events";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import express from "express";
import { describe, expect, it, vi } from "vitest";
import { rateLimit } from "express-rate-limit";
import { publicExecutionRateLimit } from "../src/schemas/execution-rate-limit";
import * as hardening from "../src/schemas/api-hardening";

const INDEX_TS = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const ROUTE_TS = fileURLToPath(new URL("../src/routes/deployment.route.ts", import.meta.url));

function makeRequest() {
    return {
        ip: "203.0.113.10",
        method: "GET",
        originalUrl: "/api/v1/execute/workflow/deployment-1",
        headers: {},
        app: {
            get(setting: string) {
                return setting === "trust proxy" ? false : undefined;
            },
        },
    } as any;
}

function makeResponse() {
    return {
        statusCode: 200,
        body: undefined as unknown,
        headersSent: false,
        writableEnded: false,
        headers: {} as Record<string, string>,
        setHeader(name: string, value: string | number) {
            this.headers[name] = String(value);
            return this;
        },
        getHeader(name: string) {
            return this.headers[name];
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
    } as any;
}

describe("public execution rate limit", () => {
    it("uses a bounded fixed window and does not add headers to successful responses", () => {
        expect(publicExecutionRateLimit.windowMs).toBe(60_000);
        expect(publicExecutionRateLimit.max).toBeGreaterThan(0);
        expect(publicExecutionRateLimit.max).toBeLessThanOrEqual(120);
        expect((publicExecutionRateLimit.message as { error?: string }).error).toEqual(expect.any(String));
        expect(publicExecutionRateLimit.legacyHeaders).toBe(false);
        expect(publicExecutionRateLimit.standardHeaders).toBe(false);
    });

    it("blocks a client that exceeds the configured window limit", async () => {
        const limiter = rateLimit(publicExecutionRateLimit);
        const max = publicExecutionRateLimit.max as number;
        let allowed = 0;

        for (let index = 0; index < max; index += 1) {
            const next = vi.fn();
            await limiter(makeRequest(), makeResponse(), next);
            if (next.mock.calls.length === 1) allowed += 1;
        }

        const blockedResponse = makeResponse();
        const blockedNext = vi.fn();
        await limiter(makeRequest(), blockedResponse, blockedNext);

        expect(allowed).toBe(max);
        expect(blockedNext).not.toHaveBeenCalled();
        expect(blockedResponse.statusCode).toBe(429);
        expect(blockedResponse.body).toEqual(publicExecutionRateLimit.message);
    });

    it("is mounted on the public execution route before the deployment router", () => {
        const source = readFileSync(INDEX_TS, "utf8");

        expect(source).toMatch(/rateLimit\(publicExecutionRateLimit\)/);
        expect(source.indexOf("app.use('/api/v1/execute/workflow', publicExecutionLimiter)")).toBeGreaterThan(-1);
        expect(
            source.indexOf("app.use('/api/v1/execute/workflow', publicExecutionLimiter)"),
        ).toBeLessThan(source.indexOf("app.use('/api/v1/execute/workflow', deploymentRoutes)"));
    });
});

describe("per-deployment public execution quota (D-19)", () => {
    function config(): any {
        return (hardening as any).perDeploymentExecutionRateLimit;
    }

    function requestFor(deploymentId: string, ip: string) {
        return {
            params: { deploymentId },
            ip,
            method: "GET",
            originalUrl: `/api/v1/execute/workflow/${deploymentId}`,
            headers: {},
            app: {
                get(setting: string) {
                    return setting === "trust proxy" ? false : undefined;
                },
            },
        } as any;
    }

    it("uses a 60 requests/minute window with no success-shape headers", () => {
        const policy = config();
        expect(policy).toBeDefined();
        expect(policy.windowMs).toBe(60_000);
        expect(policy.max).toBe(60);
        expect(policy.legacyHeaders).toBe(false);
        expect(policy.standardHeaders).toBe(false);
        expect((policy.message as { error?: string }).error).toEqual(expect.any(String));
    });

    it("keys buckets by deployment id, independent of client IP", () => {
        const policy = config();
        expect(policy).toBeDefined();
        const keyFor = (deploymentId: string, ip: string) =>
            policy.keyGenerator(requestFor(deploymentId, ip), {}, () => {});

        expect(keyFor("deployment-a", "203.0.113.1")).toBe(keyFor("deployment-a", "203.0.113.2"));
        expect(keyFor("deployment-a", "203.0.113.1")).not.toBe(keyFor("deployment-b", "203.0.113.1"));
    });

    it("blocks the 61st request for one deployment without affecting another", async () => {
        const policy = config();
        expect(policy).toBeDefined();
        const limiter = rateLimit(policy);
        let allowed = 0;

        for (let index = 0; index < 60; index += 1) {
            const next = vi.fn();
            await limiter(requestFor("deployment-a", `203.0.113.${index + 1}`), makeResponse(), next);
            if (next.mock.calls.length === 1) allowed += 1;
        }

        const blockedNext = vi.fn();
        const blockedResponse = makeResponse();
        await limiter(requestFor("deployment-a", "203.0.113.200"), blockedResponse, blockedNext);

        expect(allowed).toBe(60);
        expect(blockedNext).not.toHaveBeenCalled();
        expect(blockedResponse.statusCode).toBe(429);
        expect(blockedResponse.body).toEqual(policy.message);

        const otherNext = vi.fn();
        await limiter(requestFor("deployment-b", "203.0.113.201"), makeResponse(), otherNext);
        expect(otherNext).toHaveBeenCalledTimes(1);
    });

    it("keys real Express route-param requests per deployment", async () => {
        const policy = config();
        expect(policy).toBeDefined();
        const app = express();
        const limiter = rateLimit({ ...policy, max: 1 });
        app.get("/:deploymentId", limiter, (_req, res) => {
            res.status(200).json({ ok: true });
        });
        const server = app.listen(0);
        await once(server, "listening");
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

        try {
            expect((await fetch(`${base}/deployment-a`)).status).toBe(200);
            expect((await fetch(`${base}/deployment-a`)).status).toBe(429);
            expect((await fetch(`${base}/deployment-b`)).status).toBe(200);
        } finally {
            server.close();
            await once(server, "close");
        }
    });

    it("mounts the per-deployment limiter on the frozen GET route", () => {
        const source = readFileSync(ROUTE_TS, "utf8");

        expect(source).toMatch(/rateLimit\(perDeploymentExecutionRateLimit\)/);
        expect(source).toMatch(
            /router\.get\("\/:deploymentId",\s*perDeploymentLimiter,\s*executeDeployedWorkflowController\)/,
        );
    });
});

describe("public execution payload cap", () => {
    it("keeps the shared 1MB JSON body limit in front of the public route", () => {
        const source = readFileSync(INDEX_TS, "utf8");

        expect(source).toContain('process.env.JSON_BODY_LIMIT ?? "1mb"');
        expect(source).toContain("express.json({ limit: JSON_BODY_LIMIT })");
        expect(source.indexOf('process.env.JSON_BODY_LIMIT ?? "1mb"')).toBeLessThan(
            source.indexOf("app.use('/api/v1/execute/workflow', deploymentRoutes)"),
        );
    });
});
