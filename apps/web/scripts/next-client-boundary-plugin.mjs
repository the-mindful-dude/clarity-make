import { builtinModules } from "node:module";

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

// Use Node's runtime list so newer builtins and subpath exports (for example
// fs/promises and stream/promises) cannot silently fall outside this guard.
const nodeBuiltins = new Set(
  builtinModules.flatMap(name => [name, name.replace(/^node:/, "")])
);

function cleanIdentity(value) {
  if (typeof value !== "string") return "";
  const withoutLoaders = value.slice(value.lastIndexOf("!") + 1);
  return withoutLoaders.replace(/[?#].*$/, "").replaceAll("\\", "/");
}

function nodeBuiltinFromIdentity(identity) {
  const directNodeSpecifier = identity.match(/\bnode:([a-z0-9_./-]+)\b/i);
  const externalSpecifier = identity.match(
    /\bexternal(?:\s+[a-z0-9_-]+)?\s+["']([a-z0-9_./-]+)["']/i
  );
  const specifier = directNodeSpecifier?.[1] ?? externalSpecifier?.[1];
  if (!specifier) return null;

  const name = specifier.replace(/^node:/, "").replace(/^node_modules\//, "");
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

function describeModule(currentModule) {
  const identities = [];
  if (typeof currentModule.resource === "string") identities.push(currentModule.resource);
  if (typeof currentModule.identifier === "function") identities.push(currentModule.identifier());
  if (typeof currentModule.nameForCondition === "function") {
    const conditionName = currentModule.nameForCondition();
    if (conditionName) identities.push(conditionName);
  }
  return identities;
}

function issuerChain(currentModule, moduleGraph) {
  const chain = [];
  const visited = new Set([currentModule]);
  let current = currentModule;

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

        for (const currentModule of modules) {
          const identities = describeModule(currentModule);
          for (const identity of identities) {
            const violation = findClientBundleBoundaryViolation(identity);
            if (!violation) continue;

            const resource = cleanIdentity(identity);
            if (reported.has(resource)) continue;
            reported.add(resource);

            const chain = issuerChain(currentModule, compilation.moduleGraph);
            const trace = chain.length ? `\\n  imported through: ${chain.join(" <- ")}` : "";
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
