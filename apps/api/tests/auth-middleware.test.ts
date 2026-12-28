import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SECRET_PREFIX } from "@neuron/shared";
import { SECRET_PREFIX as SERVER_SECRET_PREFIX } from "@neuron/shared/server";

const API_ROOT = fileURLToPath(new URL("../", import.meta.url));
const SRC_ROOT = join(API_ROOT, "src");
const INDEX_TS = join(SRC_ROOT, "index.ts");
const AUTH_MIDDLEWARE_TS = join(SRC_ROOT, "middleware/auth.ts");
const AUTH_ROUTES_TS = join(SRC_ROOT, "routes/auth.routes.ts");
const PACKAGE_JSON = join(API_ROOT, "package.json");
function sourceFilesIn(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const fullPath = join(directory, entry.name);
        if (entry.isDirectory()) {
            return sourceFilesIn(fullPath);
        }
        return entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [fullPath] : [];
    });
}

const apiSourceFiles = sourceFilesIn(SRC_ROOT);

describe("API auth surface", () => {
    it("removes the broken requireKey middleware and its dead route wiring", () => {
        expect(existsSync(AUTH_MIDDLEWARE_TS)).toBe(false);
        expect(existsSync(AUTH_ROUTES_TS)).toBe(false);

        const offenders = apiSourceFiles.filter((file) =>
            /requireKey|middleware\/auth|auth\.routes/.test(readFileSync(file, "utf8")),
        );
        expect(offenders).toEqual([]);
    });

    it("uses one canonical secret prefix with no hardcoded API source literal", () => {
        expect(SECRET_PREFIX).toBe(["nrn", "live", ""].join("_"));
        expect(SERVER_SECRET_PREFIX).toBe(SECRET_PREFIX);

        const hardcodes = apiSourceFiles.filter((file) =>
            readFileSync(file, "utf8").includes("nrn_live_"),
        );
        expect(hardcodes).toEqual([]);
    });

    it("does not mount the mock /test route or the empty auth router", () => {
        const source = readFileSync(INDEX_TS, "utf8");

        expect(source).not.toMatch(/["']\/test["']/);
        expect(source).not.toContain("testRoute");
        expect(source).not.toContain("authRoutes");
        expect(source).not.toMatch(/["']\/api\/v1\/auth["']/);
    });

    it("loads dotenv only through the declared process preload", () => {
        const source = readFileSync(INDEX_TS, "utf8");
        expect(source).not.toMatch(/dotenv/);

        const scripts = JSON.parse(readFileSync(PACKAGE_JSON, "utf8")).scripts as Record<
            string,
            string
        >;
        expect(scripts.dev).toContain("-r dotenv/config");
        expect(scripts.start).toContain("-r dotenv/config");
    });
});
