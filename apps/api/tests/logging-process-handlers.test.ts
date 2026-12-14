import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(fileURLToPath(new URL("../src/index.ts", import.meta.url)), "utf8");

function fromMarker(start: RegExp, until?: RegExp): string {
    const match = SOURCE.match(start);
    if (!match || match.index === undefined) {
        throw new Error(`missing source marker: ${start}`);
    }
    const rest = SOURCE.slice(match.index);
    if (!until) return rest;
    const end = rest.search(until);
    return end === -1 ? rest : rest.slice(0, end);
}

function errorHandlerBlock(): string {
    return fromMarker(/const globalErrorHandler\s*:/, /app\.get\(/);
}

function unhandledRejectionBlock(): string {
    return fromMarker(
        /process\.on\(\s*["']unhandledRejection["']/,
        /process\.on\(\s*["']uncaughtException["']/,
    );
}

function uncaughtExceptionBlock(): string {
    return fromMarker(/process\.on\(\s*["']uncaughtException["']/);
}

describe("typed global error handler (SC-07.3)", () => {
    it("uses ErrorRequestHandler instead of four any-typed parameters", () => {
        expect(SOURCE).toMatch(/import type \{ ErrorRequestHandler \} from ["']express["']/);
        expect(SOURCE).toMatch(/const globalErrorHandler:\s*ErrorRequestHandler\s*=/);
        expect(SOURCE).toContain("app.use(globalErrorHandler)");
        expect(SOURCE).not.toMatch(
            /\(\s*err:\s*any\s*,\s*req:\s*any\s*,\s*res:\s*any\s*,\s*next:\s*any\s*\)/,
        );
    });

    it("logs structured context and preserves both response shapes", () => {
        const block = errorHandlerBlock();

        expect(block).toMatch(/logger\.error\(/);
        expect(block).toContain("status");
        expect(block).toMatch(/\|\| 500/);
        expect(block).toMatch(/res\.status\(status\)\.json\(\{/);
        expect(block).toContain('error: "Internal Server Error"');
        expect(block).toContain(
            'message: process.env.NODE_ENV === \'development\' ? message : "An unexpected error occurred."',
        );
    });

    it("bounds the logged error to name, status, and message", () => {
        const block = errorHandlerBlock();

        expect(block).toMatch(/logger\.error\(/);
        expect(block).toMatch(/\{\s*name,\s*status,\s*message\s*\}/);
        expect(block).not.toMatch(/logger\.error\([^;]*,\s*err\s*[,)]/);
        expect(block).not.toMatch(/\.stack\b/);
    });
});

describe("process handlers (SC-07.2)", () => {
    it("logs the uncaught exception structurally before exiting non-zero", () => {
        const block = uncaughtExceptionBlock();

        expect(block).toMatch(/logger\.error\(/);
        expect(block).toMatch(/process\.exit\(1\)/);
        expect(block.indexOf("logger.error(")).toBeLessThan(block.indexOf("process.exit(1)"));
        expect(block).not.toMatch(/console\s*\./);
    });

    it("flushes stderr in the write callback before the non-zero exit", () => {
        const block = uncaughtExceptionBlock();

        expect(block).toMatch(/process\.stderr\.write\(\s*["']{2}\s*,\s*(?:\(\)\s*=>|function)/);
        expect(block.indexOf("logger.error(")).toBeLessThan(block.indexOf("process.stderr.write("));
        expect(block.indexOf("process.stderr.write(")).toBeLessThan(block.indexOf("process.exit(1)"));
        expect(block.match(/process\.exit\(1\)/g)).toHaveLength(1);
        expect(block).not.toMatch(/console\s*\./);
    });

    it("terminates after an unhandled rejection instead of continuing with uncertain state", () => {
        const block = unhandledRejectionBlock();

        expect(block).toMatch(/process\.stderr\.write\(\s*["']{2}\s*,\s*(?:\(\)\s*=>|function)/);
        expect(block).toMatch(/process\.exit\(1\)/);
        expect(block.indexOf("logger.error(")).toBeLessThan(block.indexOf("process.stderr.write("));
        expect(block.indexOf("process.stderr.write(")).toBeLessThan(block.indexOf("process.exit(1)"));
    });

    it("never logs a raw rejection promise or reason", () => {
        const block = unhandledRejectionBlock();

        expect(block).toMatch(/logger\.error\(/);
        expect(block).not.toMatch(/console\s*\./);
        expect(block).not.toMatch(/logger\.error\([^)]*,\s*(?:promise|reason)\s*[,)]/);
        expect(block).not.toMatch(/continues running/i);
    });
});

describe("startup logging and wiring preservation", () => {
    it("routes the listening message through the shared logger", () => {
        expect(SOURCE).toMatch(/logger\.info\([\s\S]*?Server listening on port/);
        expect(SOURCE).not.toMatch(/console\s*\.\s*(?:log|error|warn|info|debug|dir)\s*\(/);
    });

    it("keeps the existing middleware and route wiring strings intact", () => {
        const wiring = [
            "parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS)",
            "cors(createCorsOptions(allowedOrigins))",
            "express.json({ limit: JSON_BODY_LIMIT })",
            "rateLimit(publicExecutionRateLimit)",
            "rateLimit(authenticatedExecutionRateLimit)",
            'app.use("/api/v1/workflows", workflowRoutes)',
            "app.use('/api/v1/workspaces',workspaceRoute)",
            "app.use('/api/v1/secrets', secretRoutes)",
            "app.use('/api/v1/execute/workflow', publicExecutionLimiter)",
            "app.use('/api/v1/execute/workflow', deploymentRoutes)",
            "app.post('/api/v1/executions', authenticatedExecutionLimiter)",
            "app.use('/api/v1/executions', executionRoute)",
            "app.use(payloadTooLargeErrorHandler)",
        ];

        for (const literal of wiring) {
            expect(SOURCE, literal).toContain(literal);
        }
        expect(
            SOURCE.indexOf("app.use('/api/v1/execute/workflow', publicExecutionLimiter)"),
        ).toBeLessThan(SOURCE.indexOf("app.use('/api/v1/execute/workflow', deploymentRoutes)"));
    });
});
