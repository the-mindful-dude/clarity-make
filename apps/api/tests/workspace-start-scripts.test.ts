import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const readJson = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8"));

describe("workspace start script contract", () => {
    it("builds package dependencies before starting either application", () => {
        const rootPackage = readJson("package.json");
        const turbo = readJson("turbo.json");

        expect(rootPackage.scripts["start:api"]).toContain("turbo run start --filter=backend");
        expect(rootPackage.scripts["start:web"]).toContain("turbo run start --filter=frontend");
        expect(turbo.tasks.start.dependsOn).toContain("build");
        expect(turbo.tasks.build.dependsOn).toContain("^build");
    });

    it("starts the API from the emitted tsup entrypoint", () => {
        const api = readJson("apps/api/package.json");
        const tsup = readFileSync(resolve(root, "apps/api/tsup.config.ts"), "utf8");

        expect(api.main).toBe("dist/index.js");
        expect(api.scripts.build).toBe("tsup");
        expect(api.scripts.start).toContain("dist/index.js");
        expect(tsup).toContain("src/index.ts");
    });

    it("starts the web app through the Next production server", () => {
        const web = readJson("apps/web/package.json");

        expect(web.scripts.build).toBe("next build --webpack");
        expect(web.scripts.start).toBe("next start");
    });

    it("builds the node package entrypoints consumed by the applications", () => {
        const nodes = readJson("packages/nodes/package.json");

        expect(nodes.exports["./client"].import).toBe("./dist/client/index.js");
        expect(nodes.exports["./server"].import).toBe("./dist/server/index.js");
        expect(nodes.scripts.build).toContain("src/client/index.ts");
        expect(nodes.scripts.build).toContain("src/server/index.ts");
    });
});
