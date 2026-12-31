import { builtinModules } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceExtensions = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const ignoredDirectories = new Set([
  ".git", ".next", ".turbo", "build", "coverage", "dist", "node_modules", "out"
]);
const workspaceDirectories = ["apps", "modules", "packages", "tooling"];

function walk(directory, onFile, onDirectory = () => undefined) {
  if (!fs.existsSync(directory)) return;
  onDirectory(directory);
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) walk(absolute, onFile, onDirectory);
    } else if (entry.isFile() && sourceExtensions.has(path.extname(entry.name))) {
      onFile(absolute);
    }
  }
}

function collectWorkspace() {
  const packageRoots = new Set([repositoryRoot]);
  const packageFiles = [];
  const sourceFiles = [];

  for (const directory of workspaceDirectories) {
    walk(
      path.join(repositoryRoot, directory),
      file => sourceFiles.push(file),
      dir => {
        if (fs.existsSync(path.join(dir, "package.json"))) packageRoots.add(dir);
      }
    );
  }

  for (const packageRoot of packageRoots) {
    const manifestPath = path.join(packageRoot, "package.json");
    if (!fs.existsSync(manifestPath)) continue;
    try {
      packageFiles.push({
        root: packageRoot,
        manifest: JSON.parse(fs.readFileSync(manifestPath, "utf8"))
      });
    } catch (error) {
      throw new Error(`Unable to read package manifest ${manifestPath}: ${String(error)}`);
    }
  }

  return { packageRoots, packageFiles, sourceFiles };
}

function packageRootFor(file, packageRoots) {
  let directory = path.dirname(file);
  while (true) {
    if (packageRoots.has(directory)) return directory;
    const parent = path.dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

function resolveSourceFile(candidate) {
  const candidates = [candidate];
  const extension = path.extname(candidate);
  const sourceAlternates = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

  if (extension) {
    const stem = candidate.slice(0, -extension.length);
    if ([".js", ".jsx", ".mjs", ".cjs"].includes(extension)) {
      for (const alternate of [".ts", ".tsx", ".mts", ".cts"]) {
        candidates.push(stem + alternate);
      }
    }
  } else {
    for (const alternate of sourceAlternates) candidates.push(candidate + alternate);
    for (const alternate of sourceAlternates) candidates.push(path.join(candidate, `index${alternate}`));
  }

  return candidates.find(item => fs.existsSync(item) && fs.statSync(item).isFile()) ?? null;
}

function resolveRelativeImport(fromFile, specifier) {
  if (!specifier.startsWith(".")) return null;
  return resolveSourceFile(path.resolve(path.dirname(fromFile), specifier));
}

function createSourceFile(file, sourceText) {
  const extension = path.extname(file);
  const scriptKind = extension === ".tsx" ? ts.ScriptKind.TSX
    : [".js", ".jsx", ".mjs", ".cjs"].includes(extension) ? ts.ScriptKind.JS
    : ts.ScriptKind.TS;
  return ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
}

function getSourceFile(file) {
  return createSourceFile(file, fs.readFileSync(file, "utf8"));
}

function importIsTypeOnly(clause) {
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  return !clause.name
    && clause.namedBindings !== undefined
    && ts.isNamedImports(clause.namedBindings)
    && clause.namedBindings.elements.length > 0
    && clause.namedBindings.elements.every(element => element.isTypeOnly);
}

function exportIsTypeOnly(statement) {
  if (statement.isTypeOnly) return true;
  return statement.exportClause !== undefined
    && ts.isNamedExports(statement.exportClause)
    && statement.exportClause.elements.length > 0
    && statement.exportClause.elements.every(element => element.isTypeOnly);
}

function extractImportsFromSource(source) {
  const imports = [];

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      imports.push({
        specifier: statement.moduleSpecifier.text,
        runtime: !importIsTypeOnly(statement.importClause)
      });
    } else if (ts.isExportDeclaration(statement)
      && statement.moduleSpecifier
      && ts.isStringLiteral(statement.moduleSpecifier)) {
      imports.push({
        specifier: statement.moduleSpecifier.text,
        runtime: !exportIsTypeOnly(statement)
      });
    }
  }

  function visit(node) {
    if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const first = node.arguments[0];
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
      if (isDynamicImport || isRequire) {
        const location = source.getLineAndCharacterOfPosition(node.getStart(source));
        if (ts.isStringLiteralLike(first)) {
          imports.push({ specifier: first.text, runtime: true, line: location.line + 1 });
        } else {
          // Computed module names cannot be resolved by this static graph checker.
          // Preserve the fact that a runtime edge exists so client entry-point
          // traversal can fail closed rather than silently skipping the boundary.
          imports.push({ specifier: null, runtime: true, line: location.line + 1, computed: true });
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  for (const statement of source.statements) visit(statement);
  return imports;
}

function extractImports(file) {
  return extractImportsFromSource(getSourceFile(file));
}

function stronglyConnectedComponents(graph) {
  let nextIndex = 0;
  const indices = new Map();
  const lowLinks = new Map();
  const stack = [];
  const onStack = new Set();
  const components = [];

  function connect(node) {
    indices.set(node, nextIndex);
    lowLinks.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);

    for (const dependency of graph.get(node) ?? []) {
      if (!indices.has(dependency)) {
        connect(dependency);
        lowLinks.set(node, Math.min(lowLinks.get(node), lowLinks.get(dependency)));
      } else if (onStack.has(dependency)) {
        lowLinks.set(node, Math.min(lowLinks.get(node), indices.get(dependency)));
      }
    }

    if (lowLinks.get(node) === indices.get(node)) {
      const component = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        component.push(member);
      } while (member !== node);
      if (component.length > 1 || (graph.get(node) ?? new Set()).has(node)) {
        components.push(component);
      }
    }
  }

  for (const node of graph.keys()) {
    if (!indices.has(node)) connect(node);
  }
  return components;
}

function assertImportExtractionSelfTest() {
  const sample = [
    'import type { TypeOnly } from "type-import";',
    'import { type InlineType } from "inline-type-import";',
    'import { type MixedType, runtimeValue } from "mixed-import";',
    'export type { TypeOnlyExport } from "type-export";',
    'export { runtimeExport } from "runtime-export";',
    'const dynamic = import("dynamic-import");',
    'const required = require("required-import");',
    'const computed = import("./" + name);'
  ].join("\n");
  const parsed = createSourceFile("dependency-graph-self-test.ts", sample);
  const actual = extractImportsFromSource(parsed);
  const expected = [
    { specifier: "type-import", runtime: false },
    { specifier: "inline-type-import", runtime: false },
    { specifier: "mixed-import", runtime: true },
    { specifier: "type-export", runtime: false },
    { specifier: "runtime-export", runtime: true },
    { specifier: "dynamic-import", runtime: true, line: 6 },
    { specifier: "required-import", runtime: true, line: 7 },
    { specifier: null, runtime: true, line: 8, computed: true }
  ];
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error("Dependency graph import parser failed its self-test.");
  }
}

function assertGraphCheckerSelfTest() {
  const cyclic = new Map([
    ["alpha", new Set(["beta"])],
    ["beta", new Set(["alpha"])],
    ["gamma", new Set()]
  ]);
  const acyclic = new Map([
    ["alpha", new Set(["beta"])],
    ["beta", new Set()]
  ]);
  if (stronglyConnectedComponents(cyclic).length !== 1
    || stronglyConnectedComponents(acyclic).length !== 0) {
    throw new Error("Dependency graph cycle detector failed its self-test.");
  }
}

function packageExportSource(packageRecord, subpath) {
  const key = subpath ? `./${subpath}` : ".";
  const mapping = packageRecord.manifest.exports?.[key];
  let target;

  if (typeof mapping === "string") target = mapping;
  else if (mapping && typeof mapping === "object") {
    target = mapping.import ?? mapping.default ?? mapping.types ?? mapping.require;
  }
  if (!target) return null;

  const absolute = path.resolve(packageRecord.root, target);
  const direct = resolveSourceFile(absolute);
  if (direct) return direct;

  const relative = path.relative(packageRecord.root, absolute);
  const distMatch = relative.match(/^dist\/(.+)\.(?:js|mjs|cjs)$/);
  if (distMatch) {
    return resolveSourceFile(path.join(packageRecord.root, "src", distMatch[1] + ".ts"))
      ?? resolveSourceFile(path.join(packageRecord.root, "src", distMatch[1] + ".tsx"));
  }
  return null;
}

function resolveWorkspaceImport(specifier, packageByName) {
  const packageRecord = [...packageByName.values()]
    .filter(record => specifier === record.manifest.name
      || specifier.startsWith(`${record.manifest.name}/`))
    .sort((left, right) => right.manifest.name.length - left.manifest.name.length)[0];
  if (!packageRecord) return null;

  const remainder = specifier === packageRecord.manifest.name
    ? ""
    : specifier.slice(packageRecord.manifest.name.length + 1);
  return packageExportSource(packageRecord, remainder);
}

function isNodeBuiltin(specifier) {
  return specifier.startsWith("node:")
    || builtinModules.includes(specifier)
    || builtinModules.includes(specifier.replace(/^node:/, ""));
}

function checkRelativeBoundaries(workspace) {
  const violations = [];
  const moduleFiles = new Set(
    workspace.sourceFiles.filter(file =>
      file.startsWith(path.join(repositoryRoot, "modules") + path.sep)
    )
  );
  const moduleGraph = new Map([...moduleFiles].map(file => [file, new Set()]));

  for (const file of workspace.sourceFiles) {
    const fromRoot = packageRootFor(file, workspace.packageRoots);
    if (!fromRoot) continue;

    for (const item of extractImports(file)) {
      const target = resolveRelativeImport(file, item.specifier);
      if (!target) continue;
      const targetRoot = packageRootFor(target, workspace.packageRoots);

      if (targetRoot && targetRoot !== fromRoot) {
        violations.push(
          `Cross-package relative import: ${path.relative(repositoryRoot, file)} -> ${item.specifier} (${path.relative(repositoryRoot, target)})`
        );
      }

      if (moduleFiles.has(file) && targetRoot === fromRoot && moduleFiles.has(target)) {
        moduleGraph.get(file).add(target);
      }
    }
  }

  for (const component of stronglyConnectedComponents(moduleGraph)) {
    violations.push(
      `Circular module file dependency: ${component.map(file => path.relative(repositoryRoot, file)).join(" -> ")}`
    );
  }

  return violations;
}

function checkModulePackageCycles(packageFiles) {
  const modulePackages = packageFiles.filter(item =>
    item.root.startsWith(path.join(repositoryRoot, "modules") + path.sep)
  );
  const byName = new Map(
    modulePackages.filter(item => item.manifest.name).map(item => [item.manifest.name, item])
  );
  const graph = new Map(modulePackages.map(item => [item.root, new Set()]));

  for (const item of modulePackages) {
    const dependencies = {
      ...item.manifest.dependencies,
      ...item.manifest.devDependencies,
      ...item.manifest.peerDependencies,
      ...item.manifest.optionalDependencies
    };
    for (const dependency of Object.keys(dependencies)) {
      const target = byName.get(dependency);
      if (target) graph.get(item.root).add(target.root);
    }
  }

  return stronglyConnectedComponents(graph).map(component => {
    const names = component.map(root =>
      [...byName.values()].find(record => record.root === root)?.manifest.name ?? path.relative(repositoryRoot, root)
    );
    return `Circular module package dependency: ${names.join(" -> ")}`;
  });
}

function checkClientEntryPoints(workspace) {
  const violations = [];
  const packageByName = new Map(
    workspace.packageFiles
      .filter(item => item.manifest.name)
      .map(item => [item.manifest.name, item])
  );

  for (const packageRecord of workspace.packageFiles) {
    if (!packageRecord.root.startsWith(path.join(repositoryRoot, "modules") + path.sep)) continue;
    const entry = path.join(packageRecord.root, "src", "client.ts");
    if (!fs.existsSync(entry)) continue;

    const visited = new Set();
    const queue = [entry];
    while (queue.length) {
      const file = queue.pop();
      if (visited.has(file)) continue;
      visited.add(file);

      for (const item of extractImports(file).filter(candidate => candidate.runtime)) {
        if (item.computed) {
          violations.push(
            `Computed runtime import cannot be statically verified from ${path.relative(repositoryRoot, file)}:${item.line}`
          );
          continue;
        }
        const specifier = item.specifier;
        if (isNodeBuiltin(specifier)
          || specifier.startsWith("@neuron/")
          || specifier === "@repo/api-client"
          || specifier.startsWith("@repo/api-client/")
          || /^@repo\/[^/]+\/server(?:\/|$)/.test(specifier)) {
          violations.push(
            `Server-only dependency reachable from ${path.relative(repositoryRoot, entry)}: ${specifier}`
          );
          continue;
        }

        if (specifier.startsWith(".")) {
          const target = resolveRelativeImport(file, specifier);
          if (!target) continue;
          const relativeTarget = path.relative(packageRecord.root, target).split(path.sep).join("/");
          if (/(^|\/)adapters\//.test(relativeTarget)
            || /(^|\/)server\.(?:ts|tsx|js|mjs|cjs)$/.test(relativeTarget)) {
            violations.push(
              `Server-only source reachable from ${path.relative(repositoryRoot, entry)}: ${relativeTarget}`
            );
            continue;
          }
          if (packageRootFor(target, workspace.packageRoots) === packageRecord.root) queue.push(target);
          continue;
        }

        if (specifier.startsWith("@repo/")) {
          const target = resolveWorkspaceImport(specifier, packageByName);
          if (target) queue.push(target);
        }
      }
    }
  }

  return violations;
}

function main() {
  assertGraphCheckerSelfTest();
  assertImportExtractionSelfTest();
  const workspace = collectWorkspace();
  const violations = [
    ...checkRelativeBoundaries(workspace),
    ...checkModulePackageCycles(workspace.packageFiles),
    ...checkClientEntryPoints(workspace)
  ];

  if (violations.length) {
    for (const violation of violations) console.error(violation);
    console.error(`Dependency graph check failed with ${violations.length} violation(s).`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `Dependency graph verified: ${workspace.sourceFiles.length} source files, ${workspace.packageFiles.length} packages; no statically resolved cross-package relative imports, module cycles, or server-only client dependencies.`
  );
}

main();
