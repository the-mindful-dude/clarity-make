import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const CONTROLLER_FILES = [
    "../src/controllers/deploy.workflow.controller.ts",
    "../src/controllers/execution.controller.ts",
    "../src/controllers/workflow.controllers.ts",
    "../src/controllers/workspace.controller.ts",
] as const;
const INDEX_FILE = "../src/index.ts";
const ALL_FILES = [...CONTROLLER_FILES, INDEX_FILE];

function read(relative: string): string {
    return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("API controller logging redaction (SC-07.1)", () => {
    it("has zero raw console calls in the leased sources", () => {
        for (const file of ALL_FILES) {
            expect(read(file), file).not.toMatch(
                /console\s*\.\s*(?:log|error|warn|info|debug|dir)\s*\(/,
            );
        }
    });

    it("imports the shared redacting logger in every leased controller", () => {
        for (const file of CONTROLLER_FILES) {
            expect(read(file), file).toMatch(
                /import\s*\{\s*logger\s*\}\s*from\s*["']@neuron\/shared["']/,
            );
        }
    });

    it("preserves benign deployment diagnostics as structured context", () => {
        const source = read(CONTROLLER_FILES[0]);
        expect(source).toMatch(/logger¶»§q«^