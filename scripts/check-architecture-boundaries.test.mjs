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
  if (area === "modules") {
    await writeFile(path.join(directory, "README.md"), "# Test module\n");
  }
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
  exports: {
    ...exports,
    "./client": "./dist/client.js",
    "./server": "./dist/server.js",
  },
  dependencies,
});

test("requires scoped workspace packages to use the @repo namespace", async () => {
  await withTemporaryRepository(async (root) => {
    await createPackage(root, "packages", "legacy", packageManifest("@legacy/legacy"));

    const violations = await scanBoundaryViolations(root);
    assert.ok(violations.some((value) => value.includes("scoped workspace packages must use the \"@repo/\" namespace")));
  });
});

test("requires each module to document itself and declare client/server exports", async () => {
  await withTemporaryRepository(async (root) => {
    const moduleDirectory = await createPackage(root, "modules", "core", {
      name: "@repo/core",
      private: true,
      type: "module",
      exports: { ".": "./dist/index.js" },
    });
    await rm(path.join(moduleDirectory, "README.md"));

    const violations = await scanBoundaryViolations(root);
    assert.ok(violations.some((value) => value.includes("module documentation is required")));
    assert.ok(violations.some((value) => value.includes('must declare the "./client" public export')));
    assert.ok(violations.some((value) => value.includes('must declare the "./server" public export')));
  });
});

test("accepts public composition imports and a workspace package behind a core adapter", async () => {
  await withTemporaryRepository(async (root) => {
    const core = await createPackage(
      root,
      "modules",
      "core",
      packageManifest("@repo/core"),
    );
    const projects = await createPackage(
      root,
      "modules",
      "projects",
      packageManifest("@repo/projects", { ".": "./dist/index.js" }, {
        "@repo/core": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "modules",
      "application",
      packageManifest("@repo/application", {
        ".": "./dist/index.js",
        "./web": "./dist/web/index.js",
      }, {
        "@repo/core": "workspace:*",
        "@repo/projects": "workspace:*",
      }),
    );
    await mkdir(path.join(core, "src", "adapters"), { recursive: true });
    await mkdir(path.join(projects, "src"), { recursive: true });
    await mkdir(path.join(root, "apps", "web"), { recursive: true });
    await writeFile(
      path.join(core, "src", "adapters", "storage.ts"),
      'import { db } from "@repo/db";\n',
    );
    await writeFile(
      path.join(projects, "src", "index.ts"),
      'import { definePort } from "@repo/core";\n',
    );
    await writeFile(
      path.join(root, "apps", "web", "page.tsx"),
      'import { createWebApplication } from "@repo/application/web";\n',
    );
    await mkdir(path.join(root, "apps", "web", "lib", "supabase"), { recursive: true });
    await writeFile(
      path.join(root, "apps", "web", "lib", "application.ts"),
      [
        'import { createWebApplication } from "@repo/application/web";',
        'import { createSupabaseAuthSessionProvider } from "@repo/core/client";',
      ].join("\\n"),
    );
    await writeFile(
      path.join(root, "apps", "web", "lib", "supabase", "server.ts"),
      [
        'import { createWebServerAuthentication } from "@repo/application/server";',
        'import { createSupabaseServerAuthProvider } from "@repo/core/server";',
      ].join("\\n"),
    );
    await writeFile(
      path.join(root, "apps", "web", "lib", "supabase", "proxy.ts"),
      [
        'import { createWebServerAuthentication } from "@repo/application/server";',
        'import { createSupabaseServerAuthProvider } from "@repo/core/server";',
      ].join("\\n"),
    );
    await mkdir(path.join(root, "apps", "api"), { recursive: true });
    await writeFile(
      path.join(root, "apps", "api", "auth.ts"),
      'import { supabaseTokenAuthenticator } from "@repo/core/server";\n',
    );

    const ui = await createPackage(
      root,
      "packages",
      "ui",
      packageManifest("@repo/ui"),
    );
    await writeFile(
      path.join(ui, "eslint.config.mjs"),
      'import config from "@repo/eslint-config/react-internal";\n',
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
      packageManifest("@repo/core"),
    );
    const projects = await createPackage(
      root,
      "modules",
      "projects",
      packageManifest("@repo/projects", { ".": "./dist/index.js" }, {
        "@repo/core": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "modules",
      "authentication",
      packageManifest("@repo/authentication"),
    );
    const application = await createPackage(
      root,
      "modules",
      "application",
      packageManifest("@repo/application", {
        ".": "./dist/index.js",
        "./web": "./dist/web/index.js",
      }),
    );
    const shared = await createPackage(
      root,
      "packages",
      "shared",
      packageManifest("@repo/shared"),
    );
    await createPackage(
      root,
      "packages",
      "db",
      packageManifest("@repo/db"),
    );

    await mkdir(path.join(core, "src"), { recursive: true });
    await mkdir(path.join(projects, "src"), { recursive: true });
    await mkdir(path.join(application, "src", "web"), { recursive: true });
    await mkdir(path.join(shared, "src"), { recursive: true });
    await mkdir(path.join(root, "apps", "web"), { recursive: true });

    await writeFile(
      path.join(core, "src", "index.ts"),
      'import "@repo/db";\n',
    );
    await writeFile(
      path.join(projects, "src", "index.ts"),
      [
        'import "@repo/core/src/private.js";',
        'import "@repo/authentication";',
      ].join("\n"),
    );
    await writeFile(
      path.join(shared, "src", "index.ts"),
      'import "@repo/core";\n',
    );
    await writeFile(
      path.join(root, "apps", "web", "page.tsx"),
      [
        '"use client";',
        'import "@repo/projects/server";',
        'import "@repo/application/server";',
        'import "@repo/core/client";',
      ].join("\n"),
    );

    const violations = await scanBoundaryViolations(root);
    assert.ok(violations.some((value) => value.includes("private module package path")));
    assert.ok(violations.some((value) => value.includes("sibling module")));
    assert.ok(violations.some((value) => value.includes("only be imported by core adapters")));
    assert.ok(violations.some((value) => value.includes("workspace packages may not import Clarity modules")));
    assert.ok(violations.some((value) => value.includes("client code may not import server-only module")));
    assert.ok(violations.some((value) => value.includes('apps/web/page.tsx: the web shell may import the web facade')));
  });
});

test("enforces the API facade only after its public export exists", async () => {
  await withTemporaryRepository(async (root) => {
    await createPackage(root, "modules", "core", packageManifest("@repo/core"));
    await createPackage(
      root,
      "modules",
      "application",
      packageManifest("@repo/application", {
        ".": "./dist/index.js",
        "./web": "./dist/web/index.js",
        "./api": "./dist/api/index.js",
      }),
    );
    await mkdir(path.join(root, "apps", "api"), { recursive: true });
    await mkdir(path.join(root, "apps", "api", "src", "composition"), { recursive: true });
    await writeFile(
      path.join(root, "apps", "api", "src", "composition", "providers.ts"),
      [
        'import { createApiApplication } from "@repo/application/api";',
        'import { createSupabaseAccessTokenAuthenticator } from "@repo/core/server";',
      ].join("\n"),
    );
    await mkdir(path.join(root, "apps", "api", "tests"), { recursive: true });
    await writeFile(
      path.join(root, "apps", "api", "tests", "provider-adapter.test.ts"),
      'import "@repo/core/server";\\n',
    );
    await writeFile(
      path.join(root, "apps", "api", "route.ts"),
      'import "@repo/core/server";\n',
    );

    const violations = await scanBoundaryViolations(root);
    assert.ok(violations.some((value) => value.includes('the API shell may only import "@repo/application/api"')));
  });
});

test("rejects circular module package dependencies", async () => {
  await withTemporaryRepository(async (root) => {
    await createPackage(
      root,
      "modules",
      "alpha",
      packageManifest("@repo/alpha", { ".": "./dist/index.js" }, {
        "@repo/beta": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "modules",
      "beta",
      packageManifest("@repo/beta", { ".": "./dist/index.js" }, {
        "@repo/alpha": "workspace:*",
      }),
    );

    const violations = await scanBoundaryViolations(root);
    assert.ok(violations.some((value) => value.includes("module dependency cycle detected")));
  });
});

test("rejects workspace package dependencies that bypass core adapters", async () => {
  await withTemporaryRepository(async (root) => {
    await createPackage(
      root,
      "modules",
      "core",
      packageManifest("@repo/core", { ".": "./dist/index.js" }, {
        "@repo/projects": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "modules",
      "projects",
      packageManifest("@repo/projects", { ".": "./dist/index.js" }, {
        "@repo/core": "workspace:*",
        "@repo/db": "workspace:*",
        "@repo/eslint-config": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "packages",
      "shared",
      packageManifest("@repo/shared", { ".": "./dist/index.js" }, {
        "@repo/core": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "packages",
      "eslint-config",
      packageManifest("@repo/eslint-config"),
    );
    await createPackage(
      root,
      "packages",
      "db",
      packageManifest("@repo/db"),
    );

    const violations = await scanBoundaryViolations(root);
    assert.ok(violations.some((value) => value.includes('modules/core/package.json: module dependency "@repo/projects"')));
    assert.ok(violations.some((value) => value.includes('modules/projects/package.json: workspace package "@repo/db"')));
    assert.ok(violations.some((value) => value.includes('modules/projects/package.json: workspace package "@repo/eslint-config"')));
    assert.ok(violations.some((value) => value.includes('packages/shared/package.json: workspace packages may not depend on Clarity modules')));
  });
});

test("rejects cross-package relative imports and server imports from client entry files", async () => {
  await withTemporaryRepository(async (root) => {
    const core = await createPackage(
      root,
      "modules",
      "core",
      packageManifest("@repo/core"),
    );
    const projects = await createPackage(
      root,
      "modules",
      "projects",
      packageManifest("@repo/projects", { ".": "./dist/index.js" }, {
        "@repo/core": "workspace:*",
      }),
    );
    await createPackage(
      root,
      "packages",
      "eslint-config",
      packageManifest("@repo/eslint-config"),
    );

    await mkdir(path.join(core, "src"), { recursive: true });
    await mkdir(path.join(projects, "src"), { recursive: true });
    await writeFile(
      path.join(projects, "src", "index.ts"),
      [
        'import "@repo/core";',
        'import "@repo/eslint-config/react-internal";',
        'import "../../core/src/index.js";',
      ].join(String.fromCharCode(10)),
    );
    await writeFile(
      path.join(projects, "src", "client.ts"),
      'import "@repo/core/server";',
    );

    const violations = await scanBoundaryViolations(root);
    assert.ok(violations.some((value) => value.includes("relative import") && value.includes("crosses its package boundary")));
    assert.ok(violations.some((value) => value.includes('workspace package "@repo/eslint-config/react-internal"')));
    assert.ok(violations.some((value) => value.includes("client code may not import server-only module")));
  });
});
