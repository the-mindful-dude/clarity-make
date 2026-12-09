import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
]);
const IGNORED_DIRECTORIES = new Set([
  ".git",
  ".next",
  ".turbo",
  "coverage",
  "dist",
  "node_modules",
]);
const IMPORT_PATTERNS = [
  /\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
];

async function sourceFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }

  const nested = await Promise.all(
    entries
      .filter((entry) => !entry.isDirectory() || !IGNORED_DIRECTORIES.has(entry.name))
      .map(async (entry) => {
        const absolutePath = path.join(directory, entry.name);
        if (entry.isDirectory()) return sourceFiles(absolutePath);
        if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) return [absolutePath];
        return [];
      }),
  );

  return nested.flat();
}

function importSpecifiers(source) {
  const values = new Set();

  for (const pattern of IMPORT_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of source.matchAll(pattern)) {
      if (match[1]) values.add(match[1]);
    }
  }

  return [...values];
}

function packageLocation(root, absolutePath, area) {
  const areaRoot = path.join(root, area);
  const relative = path.relative(areaRoot, absolutePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
  const [name] = relative.split(path.sep);
  return name || null;
}

function isWithin(parent, child) {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function findNearestPackageRoot(root, absolutePath, area) {
  const areaRoot = path.join(root, area);
  let directory = path.dirname(absolutePath);

  while (isWithin(areaRoot, directory)) {
    try {
      await readFile(path.join(directory, "package.json"), "utf8");
      return directory;
    } catch {
      // Continue to the parent; nested workspaces may have nested packages.
    }

    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }

  return null;
}

async function readWorkspacePackageManifests(root) {
  const packagesRoot = path.join(root, "packages");
  const manifests = [];

  async function visit(directory) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) {
          await visit(path.join(directory, entry.name));
        }
        continue;
      }

      if (entry.name !== "package.json") continue;
      const absolutePath = path.join(directory, entry.name);
      try {
        const manifest = JSON.parse(await readFile(absolutePath, "utf8"));
        if (typeof manifest.name === "string") {
          manifests.push({ directory, manifest });
        }
      } catch {
        // Invalid manifests are reported by the package manager/build pipeline.
      }
    }
  }

  await visit(packagesRoot);
  return manifests;
}

async function readModulePackages(root) {
  const modulesRoot = path.join(root, "modules");
  let entries;
  try {
    entries = await readdir(modulesRoot, { withFileTypes: true });
  } catch {
    return new Map();
  }

  const packages = new Map();
  for (const entry of entries.filter((value) => value.isDirectory())) {
    const directory = path.join(modulesRoot, entry.name);
    try {
      const manifest = JSON.parse(
        await readFile(path.join(directory, "package.json"), "utf8"),
      );
      if (typeof manifest.name === "string") {
        packages.set(manifest.name, { directory, slug: entry.name, manifest });
      }
    } catch {
      // A source directory without a package manifest is not a published module.
    }
  }

  return packages;
}

function hasDeclaredExport(manifest, subpath) {
  if (!manifest.exports) return false;
  if (typeof manifest.exports === "string") return subpath === ".";
  return Object.hasOwn(manifest.exports, subpath);
}

function moduleDependencyCycles(packages) {
  const graph = new Map();

  for (const [name, entry] of packages) {
    const dependencies = {
      ...entry.manifest.dependencies,
      ...entry.manifest.peerDependencies,
    };
    graph.set(
      name,
      Object.keys(dependencies ?? {}).filter((dependency) => packages.has(dependency)),
    );
  }

  const visited = new Set();
  const active = new Set();
  const reported = new Set();
  const cycles = [];

  function visit(name, chain) {
    if (active.has(name)) {
      const start = chain.indexOf(name);
      const cycle = [...chain.slice(start), name];
      const normalized = cycle.slice(0, -1).sort().join(" -> ");
      if (!reported.has(normalized)) {
        reported.add(normalized);
        cycles.push(cycle.join(" -> "));
      }
      return;
    }
    if (visited.has(name)) return;

    active.add(name);
    for (const dependency of graph.get(name) ?? []) {
      visit(dependency, [...chain, name]);
    }
    active.delete(name);
    visited.add(name);
  }

  for (const name of graph.keys()) visit(name, []);
  return cycles;
}

export async function scanBoundaryViolations(root) {
  const modulesRoot = path.join(root, "modules");
  const packagesRoot = path.join(root, "packages");
  const modulePackages = await readModulePackages(root);
  const workspacePackageManifests = await readWorkspacePackageManifests(root);
  const workspacePackageNames = new Set(
    workspacePackageManifests.map(({ manifest }) => manifest.name),
  );
  const applicationPackage = modulePackages.get("@repo/application");
  const hasApiFacade = applicationPackage
    ? hasDeclaredExport(applicationPackage.manifest, "./api")
    : false;
  const violations = [];

  const namedWorkspacePackages = [
    ...[...modulePackages.values()].map((entry) => ({
      ...entry,
      relativeManifestPath: `modules/${entry.slug}/package.json`,
    })),
    ...workspacePackageManifests.map((entry) => ({
      ...entry,
      relativeManifestPath: `${path.relative(root, path.join(entry.directory, "package.json")).split(path.sep).join("/")}`,
    })),
  ];

  for (const entry of namedWorkspacePackages) {
    if (entry.manifest.name.startsWith("@") && !entry.manifest.name.startsWith("@repo/")) {
      violations.push(
        `${entry.relativeManifestPath}: scoped workspace packages must use the "@repo/" namespace (found "${entry.manifest.name}").`,
      );
    }
  }

  for (const entry of modulePackages.values()) {
    const dependencies = {
      ...entry.manifest.dependencies,
      ...entry.manifest.peerDependencies,
      ...entry.manifest.optionalDependencies,
      ...entry.manifest.devDependencies,
    };

    for (const dependency of Object.keys(dependencies)) {
      if (workspacePackageNames.has(dependency) && entry.slug !== "core") {
        violations.push(
          `modules/${entry.slug}/package.json: workspace package "${dependency}" may only be a dependency of core adapters.`,
        );
      }

      if (modulePackages.has(dependency)) {
        const allowed = entry.slug === "application" ||
          (entry.slug !== "core" && dependency === "@repo/core");
        if (!allowed) {
          violations.push(
            `modules/${entry.slug}/package.json: module dependency "${dependency}" violates module dependency direction.`,
          );
        }
      }
    }
  }

  for (const entry of workspacePackageManifests) {
    const dependencies = {
      ...entry.manifest.dependencies,
      ...entry.manifest.peerDependencies,
      ...entry.manifest.optionalDependencies,
      ...entry.manifest.devDependencies,
    };

    for (const dependency of Object.keys(dependencies)) {
      if (modulePackages.has(dependency)) {
        violations.push(
          `${path.relative(root, entry.directory).split(path.sep).join("/")}/package.json: workspace packages may not depend on Clarity modules ("${dependency}").`,
        );
      }
    }
  }

  const packageFiles = (
    await Promise.all([
      sourceFiles(modulesRoot),
      sourceFiles(packagesRoot),
      sourceFiles(path.join(root, "apps")),
    ])
  ).flat();
  for (const absolutePath of packageFiles) {
    const source = await readFile(absolutePath, "utf8");
    const moduleOwner = packageLocation(root, absolutePath, "modules");
    const packageOwner = packageLocation(root, absolutePath, "packages");
    const relativePath = path.relative(root, absolutePath).split(path.sep).join("/");
    const isClientFile =
      source.startsWith('"use client"') ||
      source.startsWith("'use client'") ||
      /\/src\/(web|client|queries|state)\//.test(relativePath) ||
      /\/src\/client\.[cm]?[jt]sx?$/.test(relativePath);

    for (const specifier of importSpecifiers(source)) {
      const repoMatch = specifier.match(/^@repo\/([^/]+)(.*)$/);
      const moduleMatch =
        repoMatch !== null && modulePackages.has(`@repo/${repoMatch[1]}`);
      const isPrivateModulePath =
        moduleMatch && /\/(src|dist|internal)(\/|$)/.test(repoMatch[2]);

      if (isPrivateModulePath) {
        violations.push(
          `${relativePath}: private module package path "${specifier}" is not a public export.`,
        );
      }

      if (moduleOwner) {
        const isCoreAdapter =
          moduleOwner === "core" &&
          relativePath.startsWith("modules/core/src/adapters/");

        if (moduleMatch && !isPrivateModulePath) {
          const targetName = `@repo/${repoMatch[1]}`;
          const target = modulePackages.get(targetName);
          const subpath = repoMatch[2] ? "." + repoMatch[2] : ".";
          if (!target) {
            violations.push(
              `${relativePath}: references unknown module package "${targetName}".`,
            );
          } else if (!hasDeclaredExport(target.manifest, subpath)) {
            violations.push(
              `${relativePath}: "${specifier}" is not declared in ${targetName}'s export map.`,
            );
          }

          if (
            moduleOwner !== "application" &&
            repoMatch[1] !== moduleOwner &&
            repoMatch[1] !== "core"
          ) {
            violations.push(
              `${relativePath}: domain modules may not import sibling module "${targetName}".`,
            );
          }
        }

        const importedPackageName = specifier.startsWith("@")
          ? specifier.split("/").slice(0, 2).join("/")
          : specifier.split("/")[0];
        if (
          workspacePackageNames.has(importedPackageName) &&
          !isCoreAdapter
        ) {
          violations.push(
            `${relativePath}: workspace package "${specifier}" may only be imported by core adapters.`,
          );
        }

        if (specifier.startsWith(".")) {
          const resolved = path.resolve(path.dirname(absolutePath), specifier);
          if (isWithin(modulesRoot, resolved)) {
            const targetOwner = packageLocation(root, resolved, "modules");
            if (targetOwner && targetOwner !== moduleOwner) {
              violations.push(
                `${relativePath}: cross-module relative import into "modules/${targetOwner}" is not allowed.`,
              );
            }
          }
        }
      }

      if (packageOwner && moduleMatch) {
        violations.push(
          `${relativePath}: workspace packages may not import Clarity modules ("${specifier}").`,
        );
      }

      if (packageOwner && specifier.startsWith(".")) {
        const resolved = path.resolve(path.dirname(absolutePath), specifier);
        if (isWithin(modulesRoot, resolved)) {
          violations.push(
            `${relativePath}: workspace packages may not import source from modules/.`,
          );
        }
      }

      if (relativePath.startsWith("apps/web/") && moduleMatch) {
        const isWebFacade = specifier === "@repo/application/web";
        const isServerFacade =
          specifier === "@repo/application/server" &&
          !isClientFile &&
          (relativePath.startsWith("apps/web/lib/supabase/") ||
            relativePath.endsWith("/route.ts") ||
            relativePath.endsWith("/proxy.ts"));
        // Provider adapters may be selected only at explicit host composition roots.
        const isProviderComposition =
          (relativePath === "apps/web/lib/application.ts" &&
            specifier === "@repo/core/client") ||
          (["apps/web/lib/supabase/server.ts", "apps/web/lib/supabase/proxy.ts"].includes(relativePath) &&
            specifier === "@repo/core/server");
        if (!isWebFacade && !isServerFacade && !isProviderComposition) {
          violations.push(
            `${relativePath}: the web shell may import the web facade, and the server facade only from server entry files; "${specifier}" is not allowed here.`,
          );
        }
      }

      const isApiProviderComposition =
        relativePath === "apps/api/src/composition/providers.ts" &&
        specifier === "@repo/core/server";
      const isTestFile =
        /(?:^|\\/)(?:tests?|__tests__)\\/|\\.(?:test|spec)\\.[cm]?[jt]sx?$/.test(relativePath);
      if (
        hasApiFacade &&
        relativePath.startsWith("apps/api/") &&
        moduleMatch &&
        specifier !== "@repo/application/api" &&
        !isApiProviderComposition &&
        !isTestFile
      ) {
        violations.push(
          `${relativePath}: the API shell may only import "@repo/application/api", not "${specifier}".`,
        );
      }

      if (specifier.startsWith(".") && (moduleOwner || packageOwner)) {
        const area = moduleOwner ? "modules" : "packages";
        const ownerRoot = await findNearestPackageRoot(root, absolutePath, area);
        const resolved = path.resolve(path.dirname(absolutePath), specifier);
        if (ownerRoot && !isWithin(ownerRoot, resolved)) {
          violations.push(
            `${relativePath}: relative import "${specifier}" crosses its package boundary.`,
          );
        }
      }

      if (
        isClientFile &&
        moduleMatch &&
        /\/server(?:\/|$)/.test(specifier)
      ) {
        violations.push(
          `${relativePath}: client code may not import server-only module "${specifier}".`,
        );
      }
    }
  }

  for (const [name, entry] of modulePackages) {
    try {
      await readFile(path.join(entry.directory, "README.md"), "utf8");
    } catch {
      violations.push(`modules/${entry.slug}/README.md: module documentation is required.`);
    }

    for (const subpath of ["./client", "./server"]) {
      if (!hasDeclaredExport(entry.manifest, subpath)) {
        violations.push(`modules/${entry.slug}/package.json: "${name}" must declare the "${subpath}" public export.`);
      }
    }
  }

  for (const cycle of moduleDependencyCycles(modulePackages)) {
    violations.push(`module dependency cycle detected: ${cycle}.`);
  }

  return [...new Set(violations)].sort();
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  const root = path.resolve(path.dirname(currentFile), "..");
  const violations = await scanBoundaryViolations(root);

  if (violations.length > 0) {
    for (const violation of violations) {
      process.stderr.write(`- ${violation}\n`);
    }
    process.stderr.write(`Found ${violations.length} architecture boundary violation(s).\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write("Architecture boundaries verified.\n");
  }
}
