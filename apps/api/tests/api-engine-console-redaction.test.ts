import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const LEASED_SOURCES = [
    "src/services/supabase/supabase.services.ts",
    "src/application/internal-execution.service.ts",
    "src/engine/services/executionLogger.ts",
    "../../packages/sdk/node-output/src/execution/execution.ts",
    "../../packages/sdk/node-respond/src/execution/execution.ts",
    "../../packages/sdk/node-llm/src/execution/execution.ts",
];
const RAW_CONSOLE = /\bconsole\s*\.\s*(?:log|error|warn|info|debug|dir|trace)\s*\(/;

const TOKEN_SECRET = "nrn_live_abcdef123456";
const BEARER_SECRET = `Bearer sk-abcdefghijklmnopqrstuvwxyz`;
// Benign markers prove full objects reach neither logger arguments nor stdout.
const PAYLOAD_MARKER = "sentinel-output-payload-content";
const RESPOND_MARKER = "sentinel-respond-body";
const SCHEMA_MARKER = "sentinel-schema-description";

const fakes = vi.hoisted(() => ({
    authenticate: vi.fn(),
    createExecution: vi.fn(),
    executeWorkflow: vi.fn(),
    updateExecutionStatus: vi.fn(),
    createExecutionLog: vi.fn(),
    updateExecutionLog: vi.fn(),
    workflowRuntime: vi.fn(),
    generateText: vi.fn(),
    outputObject: vi.fn((schema: unknown) => schema),
    createGoogleGenerativeAI: vi.fn(() => () => "test-model"),
}));

vi.mock("@repo/core/server", async (importOriginal) => ({
    ...await importOriginal<typeof import("@repo/core/server")>(),
    supabaseTokenAuthenticator: { authenticate: fakes.authenticate },
}));

vi.mock("@repo/db", () => ({
    createExecutionLog: fakes.createExecutionLog,
    updateExecutionLog: fakes.updateExecutionLog,
}));

vi.mock("../src/composition/providers.js", () => ({
    apiApplication: { realtime: { workflowRuntime: fakes.workflowRuntime } },
}));

vi.mock("ai", () => ({
    generateText: fakes.generateText,
    Output: { object: fakes.outputObject },
}));

vi.mock("@ai-sdk/google", () => ({
    createGoogleGenerativeAI: fakes.createGoogleGenerativeAI,
}));

import { logger } from "@repo/shared";
import { getUserFromRequest } from "../src/services/supabase/supabase.services";
import { InternalExecutionService } from "../src/application/internal-execution.service";
import {
    logNodeExecutionEnd,
    logNodeExecutionStart,
} from "../src/engine/services/executionLogger";
import { nodeExecutors } from "@repo/nodes/server";

const capturedConsole: string[] = [];

function render(value: unknown): string {
    if (typeof value === "string") return value;
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    return inspect(value, { depth: 8 });
}

let restoreConsole: () => void;
let loggerSpies: Array<ReturnType<typeof vi.spyOn>>;

beforeEach(() => {
    vi.clearAllMocks();
    capturedConsole.length = 0;
    const capture = (...args: unknown[]) => {
        capturedConsole.push(args.map(render).join(" "));
    };
    const methods = ["log", "dir", "error", "warn", "info", "debug"] as const;
    const consoleSpies = methods.map((method) =>
        vi.spyOn(console, method).mockImplementation(capture),
    );
    restoreConsole = () => consoleSpies.forEach((spy) => spy.mockRestore());
    loggerSpies = ["error", "warn", "info", "debug"].map((method) =>
        vi.spyOn(logger, method as keyof typeof logger),
    );
    fakes.workflowRuntime.mockReturnValue({ dispatch: vi.fn(async () => undefined) });
});

afterEach(() => {
    restoreConsole();
    vi.restoreAllMocks();
});

function printed(): string {
    return capturedConsole.join("\n");
}

describe("API engine/service console redaction", () => {
    it("has no raw console calls in the leased engine/service sources", () => {
        const offenders = LEASED_SOURCES.filter((relativePath) =>
            RAW_CONSOLE.test(readFileSync(join(apiDir, relativePath), "utf8")),
        );
        expect(offenders).toEqual([]);
    });

    it("routes auth errors through the redacting logger instead of printing the raw message", async () => {
        fakes.authenticate.mockResolvedValue({
            ok: false,
            error: { code: "authentication.verification_unavailable", retryable: true },
        });

        const user = await getUserFromRequest({
            headers: { authorization: `Bearer ${TOKEN_SECRET}` },
        } as any);

        const warnSpy = loggerSpies[1]!;
        restoreConsole();

        expect(user).toBeNull();
        expect(warnSpy).toHaveBeenCalledWith(
            "Auth",
            "Authentication verification is temporarily unavailable",
        );
        expect(printed()).not.toContain(TOKEN_SECRET);
    });

    it("routes internal execution failures through the redacting logger and still records failure status", async () => {
        fakes.createExecution.mockResolvedValue({ id: "execution-1" });
        fakes.executeWorkflow.mockRejectedValue(new Error(`failed with ${TOKEN_SECRET}`));
        fakes.updateExecutionStatus.mockResolvedValue({ id: "execution-1" });

        const service = new InternalExecutionService({
            executeWorkflow: fakes.executeWorkflow,
            createExecution: fakes.createExecution,
            updateExecutionStatus: fakes.updateExecutionStatus,
        });
        const accepted = await service.start({
            workflowId: "workflow-1",
            userId: "user-1",
            graph: { nodes: [], edges: [] },
            request: {},
        });
        await vi.waitFor(() => expect(fakes.updateExecutionStatus).toHaveBeenCalled());

        const errorSpy = loggerSpies[0]!;
        restoreConsole();

        expect(accepted).toEqual({ ok: true, executionId: "execution-1" });
        expect(errorSpy).toHaveBeenCalled();
        expect(errorSpy.mock.calls[0]?.[0]).toBe("InternalExecution");
        expect(JSON.stringify(errorSpy.mock.calls[0])).toContain("workflow-1");
        expect(printed()).not.toContain(TOKEN_SECRET);
        expect(fakes.updateExecutionStatus).toHaveBeenCalledWith(
            expect.objectContaining({
                executionId: "execution-1",
                status: "failed",
                result: `failed with ${TOKEN_SECRET}`,
            }),
            "workflow-1",
        );
    });

    it("routes execution telemetry start and end failures through the redacting logger", async () => {
        fakes.createExecutionLog.mockRejectedValue(new Error(`db rejected ${BEARER_SECRET}`));
        fakes.updateExecutionLog.mockRejectedValue(new Error(`update failed ${TOKEN_SECRET}`));

        await expect(
            logNodeExecutionStart({
                runId: "run-1",
                nodeId: "node-1",
                input: { apiKey: TOKEN_SECRET },
                userId: "user-1",
                nodeType: "http",
                workflowId: "workflow-1",
                nodeLabel: "HTTP",
            }),
        ).rejects.toThrow(BEARER_SECRET);

        await expect(
            logNodeExecutionEnd({
                logId: "log-1",
                output: { apiKey: TOKEN_SECRET },
                error: `failed ${TOKEN_SECRET}`,
                duration: 10,
            }, "workflow-1", "node-1"),
        ).rejects.toThrow(TOKEN_SECRET);

        const errorSpy = loggerSpies[0]!;
        restoreConsole();

        expect(errorSpy).toHaveBeenCalledTimes(2);
        expect(errorSpy.mock.calls[0]?.[0]).toBe("ExecutionLogger");
        expect(JSON.stringify(errorSpy.mock.calls[0])).toContain("run-1");
        expect(JSON.stringify(errorSpy.mock.calls[1])).toContain("log-1");
        expect(Object.keys(errorSpy.mock.calls[0]?.[3] ?? {}).sort()).toEqual([
            "nodeId",
            "runId",
            "workflowId",
        ]);
        expect(Object.keys(errorSpy.mock.calls[1]?.[3] ?? {}).sort()).toEqual([
            "logId",
            "nodeId",
            "workflowId",
        ]);
        expect(printed()).not.toContain(TOKEN_SECRET);
        expect(printed()).not.toContain(BEARER_SECRET);
    });

    it("keeps active output and respond executors from logging payloads or secrets", async () => {
        const processed = await nodeExecutors["Utility.Output"]({
            nodeType: "Utility.Output",
            config: {
                template: JSON.stringify({
                    apiKey: TOKEN_SECRET,
                    message: "ok",
                    marker: PAYLOAD_MARKER,
                }),
                format: { type: "json", minify: false },
                delivery: { isPrimary: true },
                includeMetadata: false,
                label: "Output",
            } as any,
            input: {},
        });

        const response = await nodeExecutors["Network.Respond"]({
            nodeType: "Network.Respond",
            config: {
                statusCode: 201,
                body: { ok: true, marker: RESPOND_MARKER },
                headers: {
                    Authorization: BEARER_SECRET,
                    "X-Diagnostic-Marker": RESPOND_MARKER,
                },
            } as any,
            input: {},
        });

        const debugSpy = loggerSpies[3]!;
        restoreConsole();

        expect(processed).toMatchObject({
            success: true,
            output: { format: "json", isPrimary: true },
        });
        expect((processed.output as any).content).toContain("ok");
        expect((processed.output as any).content).toContain(PAYLOAD_MARKER);
        expect(response).toMatchObject({
            success: true,
            output: {
                __isTerminal: true,
                status: 201,
                body: { ok: true, marker: RESPOND_MARKER },
                headers: { Authorization: BEARER_SECRET, "X-Diagnostic-Marker": RESPOND_MARKER },
            },
        });

        const respondContext = debugSpy.mock.calls.find(
            (call) => call[1] === "Respond node config received",
        )?.[2] as Record<string, unknown> | undefined;
        expect(respondContext).toMatchObject({
            nodeType: "Network.Respond",
            statusCode: 201,
            headerCount: 2,
        });
        expect(Object.keys(respondContext!).sort()).toEqual([
            "headerCount",
            "nodeType",
            "statusCode",
        ]);

        for (const call of debugSpy.mock.calls) {
            expect(JSON.stringify(call)).not.toContain(PAYLOAD_MARKER);
            expect(JSON.stringify(call)).not.toContain(RESPOND_MARKER);
            expect(JSON.stringify(call)).not.toContain(TOKEN_SECRET);
            expect(JSON.stringify(call)).not.toContain(BEARER_SECRET);
        }
        expect(printed()).not.toContain(TOKEN_SECRET);
        expect(printed()).not.toContain(BEARER_SECRET);
        expect(printed()).not.toContain(PAYLOAD_MARKER);
        expect(printed()).not.toContain(RESPOND_MARKER);
    });

    it("keeps active LLM executor results while suppressing user-derived schema logs", async () => {
        fakes.generateText.mockResolvedValue({
            text: "text-result",
            output: { parsed: true },
            usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
            finishReason: "stop",
        });

        const result = await nodeExecutors["AI.Llm"]({
            nodeType: "AI.Llm",
            config: {
                model: "test-model",
                provider: "google",
                systemPrompt: "system",
                userPrompt: "user",
                temperature: 0.2,
                apiKey: "sk-test-secret",
                jsonMode: true,
                outputSchema: `{ note: z.string().describe("${TOKEN_SECRET}"), detail: z.string().describe("${SCHEMA_MARKER}") }`,
            } as any,
            input: {},
        });

        restoreConsole();

        expect(result).toMatchObject({
            success: true,
            output: { content: { parsed: true }, usage: { totalTokens: 3 } },
        });
        expect(printed()).not.toContain(TOKEN_SECRET);
        expect(printed()).not.toContain(SCHEMA_MARKER);
        for (const spy of loggerSpies) {
            expect(JSON.stringify(spy.mock.calls)).not.toContain(TOKEN_SECRET);
            expect(JSON.stringify(spy.mock.calls)).not.toContain(SCHEMA_MARKER);
        }
    });
});
