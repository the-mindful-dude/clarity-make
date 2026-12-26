const PLUGIN_NAME = "ClarityClientBundleBoundaryPlugin";

const forbiddenPackagePatterns = [
  /(?:^|\/)node_modules\/server-only(?:\/|$)/,
  /(?:^|\/)node_modules\/@repo\/api-client(?:\/|$)/,
  /(?:^|\/)node_modules\/@repo\/[^/]+\/server(?:\/|$)/,
  /(?:^|\/)node_modules\/@neuron\/db(?:\/|$)/,
  /(?:^|\/)node_modules\/@neuron\/[^/]+\/server(?:\/|$)/,
];

const forbiddenWorkspacePatterns = [
  /(?:^|\/)modules\/[^/]+\/(?:src\/(?:adapters|server)(?:\/|$)|dist\/server(?:\/|$))/,
  /(?:^|\/)modules\/[^/]+\/(?:src\/)?server\.(?:[cm]?[jt]sx?)(?:$|\?)/,
];

const nodeBuiltins = new Set([
  "assert", "buffer", "child_process", "cluster", "console", "constants",
  "crypto", "dgram", "diagnostics_channel", "dns", "domain", "events",
  "fs", "http", "http2", "https", "module", "net", "os", "path",
  "perf_hooks", "process", "punycode", "querystring", "readline",
  "repl", "stream", "string_decoder", "sys", "timers", "tls", "tty",
  "url", "util", "v8", "vm", "wasi", "worker_threads", "zlib"
]);

function cleanIdentity(value) {
  if (typeof value !== "string") return "";
  const withoutLoaders = value.slice(value.lastIndexOf("!") + 1);
  return withoutLoaders.replace(/[?#].*$/, "").replaceAll("\\", "/");
}

function nodeBuiltinFromIdentity(identity) {
  const match = identity.match(/\bnode:([a-z0-9_/-]+)\b/i)
    ?? identity.match(/\b(?:commonjs|module|amd|root)\s+["']([a-z0-9_/-]+)["']/i);
  if (!match) return null;
  const name = match[1].replace(/^node:/, "").replace(/^node_modules\//, "");
  return nodeBuiltins.has(name) ? name : null;
}

export function findClientBundleBoundaryViolation(identity) {
  const cleaned = cleanIdentity(identity);
  if (!cleaned) return null;

  const builtin = nodeBuiltinFromIdentity(cleaned);
  if (builtin) return `Node.js builtin "${builtin}" is present in a browser compilation`;

  const packagePattern = forbiddenPackagePatterns.find(pattern => pattern.test(cleaned));
  if (packagePattern) return "server-only or server adapter package is present in a browser compilation";

  const workspacePattern = forbiddenWorkspacePatterns.find(pattern => pattern.test(cleaned));
  if (workspacePattern) return "server-only workspace source is present in a browser compilation";

  return null;
}

function describeModule(module) {
  const identities = [];
  if (typeof module.resource === "string") identities.push(module.resource);
  if (typeof module.identifier === "function") identities.push(module.identifier());
  if (typeof module.nameForCondition === "function") {
    const conditionName = module.nameForCondition();
    if (conditionName) identities.push(conditionName);
  }
  return identities;
}

function issuerChain(module, moduleGraph) {
  const chain = [];
  const visited = new Set([module]);
  let current = module;

  while (current && chain.length < 8) {
    const issuer = moduleGraph?.getIssuer?.(current);
    if (!issuer || visited.has(issuer)) break;
    visited.add(issuer);
    const identity = describeModule(issuer)[0];
    if (identity) chain.push(cleanIdentity(identity));
    current = issuer;
  }

  return chain;
}

export class ClientBundleBoundaryPlugin {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, compilation => {
      compilation.hooks.finishModules.tap(PLUGIN_NAME, modules => {
        const reported = new Set();

        for (const module of modules) {
          const identities = describeModule(module);
          for (const identity of identities) {
            const violation = findClientBundleBoundaryViolation(identity);
            if (!violation) continue;

            const resource = cleanIdentity(identity);
            if (reported.has(resource)) continue;
            reported.add(resource);

            const chain = issuerChain(module, compilation.moduleGraph);
            const trace = chain.length ? `\n  imported through: ${chain.join(" <- ")}` : "";
            compilation.errors.push(new Error(
              `[${PLUGIN_NAME}] ${violation}: ${resource}${trace}`
            ));
            break;
          }
        }
      });
    });
  }
}

export function installClientBundleBoundaryPlugin(config, isServer) {
  if (isServer) return config;
  config.plugins ??= [];
  config.plugins.push(new ClientBundleBoundaryPlugin());
  return config;
}
