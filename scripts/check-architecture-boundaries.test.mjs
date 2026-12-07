import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { scanBoundaryViolations } from "./check-architecture-boundaries.mjs";

async function createPackage(root, area, name, manifest) {
  const directory = path.join(root, area, name);
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, "package.json"),
    JSON.stringify(manifest, null, 2),
  );
  return directory;
}

async function withTemporaryRepository(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), "clarity-boundaries-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const packageManifest = (name, exports = { ".": "./dist/index.js" }, dependencies = {}) => ({
  name,
  private: true,
  type: "module",
  exports,
  dependencies,
});

test("accepts public composition imports and a workspace package behind a core adapter", async () => {
  await withTemporaryRepository(async (root) => {
    const core = await createPackage(
      root,
      "modules",
      "core",
      packageManifest("@clarity/core"),
    );
    const projects = await createPackage(
      root,
      "modules",
      "projects",
      packageManifest("@clarity/projects", { ".": "./dist/index.js" }, {
        "@clarity/core": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "modules",
      "application",
      packageManifest("@clarity/application", {
        ".": "./dist/index.js",
        "./web": "./dist/web/index.js",
        "./api": "./dist/api/index.js",
      }, {
        "@clarity/core": "workspace:*",
        "@clarity/projects": "workspace:*",
      }),
    );
    await mkdir(path.join(core, "src", "adapters"), { recursive: true });
    await mkdir(path.join(projects, "src"), { recursive: true });
    await mkdir(path.join(root, "apps", "web"), { recursive: true });
    await writeFile(
      path.join(core, "src", "adapters", "storage.ts"),
      'import { db } from "@neuron/db";\n',
    );
    await writeFile(
      path.join(projects, "src", "index.ts"),
      'import { definePort } from "@clarity/core";\n',
    );
    await writeFile(
      path.join(root, "apps", "web", "page.tsx"),
      'import { createWebApplication } from "@clarity/application/web";\n',
    );

    assert.deepEqual(await scanBoundaryViolations(root), []);
  });
});

test("rejects private paths, sibling imports, package-to-module imports and client server imports", async () => {
  await withTemporaryRepository(async (root) => {
    const core = await createPackage(
      root,
      "modules",
      "core",
      packageManifest("@clarity/core"),
    );
    const projects = await createPackage(
      root,
      "modules",
      "projects",
      packageManifest("@clarity/projects", { ".": "./dist/index.js" }, {
        "@clarity/core": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "modules",
      "authentication",
      packageManifest("@clarity/authentication"),
    );
    const application = await createPackage(
      root,
      "modules",
      "application",
      packageManifest("@clarity/application", {
        ".": "./dist/index.js",
        "./web": "./dist/web/index.js",
      }),
    );
    const shared = await createPackage(
      root,
      "packages",
      "shared",
      packageManifest("@neuron/shared"),
    );

    await mkdir(path.join(core, "src"), { recursive: true });
    await mkdir(path.join(projects, "src"), { recursive: true });
    await mkdir(path.join(application, "src", "web"), { recursive: true });
    await mkdir(path.join(shared, "src"), { recursive: true });
    await mkdir(path.join(root, "apps", "web"), { recursive: true });

    await writeFile(
      path.join(core, "src", "index.ts"),
      'import "@neuron/db";\n',
    );
    await writeFile(
      path.join(projects, "src", "index.ts"),
      [
        'import "@clarity/core/src/private.js";',
        'import "@clarity/authentication";',
      ].join("\n"),
    );
    await writeFile(
      path.join(shared, "src", "index.ts"),
      'import "@clarity/core";\n',
    );
    await writeFile(
      path.join(root, "apps", "web", "page.tsx"),
      [
        '"use client";',
        'import "@clarity/projects/server";',
      ].join("\n"),
    );

    const violations = await scanBoundaryViolations(root);
    assert.ok(violations.some((value) => value.includes("private Clarity module path")));
    assert.ok(violations.some((value) => value.includes("sibling module")));
    assert.ok(violations.some((value) => value.includes("only be imported by core adapters")));
    assert.ok(violations.some((value) => value.includes("workspace packages may not import Clarity modules")));
    assert.ok(violations.some((value) => value.includes("client code may not import server-only module")));
  });
});

test("rejects circular module package dependencies", async () => {
  await withTemporaryRepository(async (root) => {
    await createPackage(
      root,
      "modules",
      "alpha",
      packageManifest("@clarity/alpha", { ".": "./dist/index.js" }, {
        "@clarity/beta": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "modules",
      "beta",
      packageManifest("@clarity/beta", { ".": "./dist/index.js" }, {
        "@clarity/alpha": "workspace:*",
      }),
    );

    const violations = await scanBoundaryViolations(root);
    assert.ok(violations.some((value) => value.includes("module dependency cycle detected")));
  });
});
