import assert from "node:assert/strict";
import test from "node:test";
import {
  ClientBundleBoundaryPlugin,
  findClientBundleBoundaryViolation,
  installClientBundleBoundaryPlugin
} from "./next-client-boundary-plugin.mjs";

test("rejects server-only packages, including loader-prefixed resources", () => {
  for (const identity of [
    "/repo/node_modules/server-only/index.js",
    "next-flight-loader!/repo/node_modules/@repo/api-client/dist/index.js",
    "/repo/node_modules/@repo/organization/server/index.js",
    "/repo/node_modules/@neuron/db/dist/index.js",
    "/repo/node_modules/@neuron/auth/server/index.js"
  ]) {
    assert.ok(findClientBundleBoundaryViolation(identity), identity);
  }
});

test("rejects server adapters and server source reached through workspace symlinks", () => {
  for (const identity of [
    "/repo/modules/organization/src/adapters/postgres.repository.ts",
    "/repo/modules/authentication/src/server/session.ts",
    "/repo/modules/workspace/dist/server/index.js",
    "/repo/modules/application/src/server.ts"
  ]) {
    assert.ok(findClientBundleBoundaryViolation(identity), identity);
  }
});

test("rejects Node builtins represented as webpack externals", () => {
  for (const identity of [
    "external node:fs",
    'external commonjs "crypto"',
    'external module "node:child_process"'
  ]) {
    assert.ok(findClientBundleBoundaryViolation(identity), identity);
  }
});

test("allows browser-safe modules and similarly named non-server paths", () => {
  for (const identity of [
    "/repo/node_modules/react/index.js",
    "/repo/node_modules/@neuron/auth/dist/client.js",
    "/repo/modules/organization/src/client.ts",
    "/repo/modules/organization/src/domain/membership.ts",
    "/repo/modules/application/src/web/index.ts"
  ]) {
    assert.equal(findClientBundleBoundaryViolation(identity), null, identity);
  }
});

test("installs only in the client webpack compiler", () => {
  const plugin = {};
  const clientConfig = installClientBundleBoundaryPlugin({}, false);
  const serverConfig = installClientBundleBoundaryPlugin({}, true);
  assert.equal(clientConfig.plugins.length, 1);
  assert.ok(clientConfig.plugins[0] instanceof ClientBundleBoundaryPlugin);
  assert.equal(serverConfig.plugins, undefined);
  assert.equal(plugin.constructor, Object);
});

test("reports forbidden modules from the actual compilation module graph", () => {
  let finishModules;
  const compilation = {
    errors: [],
    moduleGraph: {
      getIssuer(module) {
        return module.parent ?? null;
      }
    },
    hooks: {
      finishModules: {
        tap(_name, callback) {
          finishModules = callback;
        }
      }
    }
  };
  const compiler = {
    hooks: {
      thisCompilation: {
        tap(_name, callback) {
          callback(compilation);
        }
      }
    }
  };
  const root = { resource: "/repo/apps/web/page.tsx" };
  const forbidden = {
    resource: "/repo/modules/organization/src/adapters/postgres.repository.ts",
    parent: root
  };

  new ClientBundleBoundaryPlugin().apply(compiler);
  finishModules(new Set([root, forbidden]));

  assert.equal(compilation.errors.length, 1);
  assert.match(compilation.errors[0].message, /server-only workspace source/);
  assert.match(compilation.errors[0].message, /imported through/);
});
