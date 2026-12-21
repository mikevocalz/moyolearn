/**
 * Dependency declaration checks for a Bun-catalog workspace.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * I shipped the bug this catches. Adding the shader probe meant adding
 * `"esbuild": "catalog:"` and `"playwright": "catalog:"` to
 * `packages/avatar/package.json` — and never adding the matching entries to
 * the workspace catalog (then `pnpm-workspace.yaml`, now the root
 * `package.json`'s `workspaces.catalog`). Nothing local complains: the package
 * typechecks, the tests pass, the probe runs. `bun install --frozen-lockfile`
 * fails, on CI, on the next person's branch.
 *
 * That is the whole shape of the problem. A catalog protocol makes "one version
 * per dependency" enforceable, and in exchange it introduces a reference that
 * only the installer resolves. Every check we run before the installer is blind
 * to it.
 *
 * ── THE TWO CHECKS ──────────────────────────────────────────────────────────
 *
 * 1. **Every `catalog:` reference resolves.** A dependency declared
 *    `catalog:` or `catalog:<name>` must exist in the root package.json's
 *    `workspaces.catalog` / `workspaces.catalogs` (Bun also accepts top-level
 *    `catalog` / `catalogs`). This is the one that bit.
 *
 * 2. **Every bare import is declared.** Every non-relative import in a
 *    package's sources must appear in its own `dependencies`,
 *    `devDependencies` or `peerDependencies` — or be a `node:` builtin, or the
 *    package importing itself. Catches the other direction: code that works
 *    only because a transitive dependency happened to be hoisted, which breaks
 *    the moment someone else's tree changes.
 *
 * Neither is clever. Both are the sort of thing a monorepo silently accumulates
 * and then debugs at the worst possible moment.
 *
 * Usage: node tools/verify_deps.mjs [repoRoot]        (default: ../..)
 *
 * SOT: docs/pack/20-build-optimization-spec.md, docs/pack/11-architectural-guardrails.md
 * SOT-KEYWORDS: dependencies catalog bun workspace install undeclared imports monorepo guardrail
 */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(process.argv[2] ?? join(here, '../../..'));

const manifestPath = join(repoRoot, 'package.json');
if (!existsSync(manifestPath)) {
  process.stderr.write(`no package.json at ${repoRoot}\n`);
  process.exit(2);
}
const rootManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const workspaces = Array.isArray(rootManifest.workspaces) ? { packages: rootManifest.workspaces } : rootManifest.workspaces;
if (!workspaces || !Array.isArray(workspaces.packages)) {
  process.stderr.write(`no workspaces.packages in ${manifestPath}\n`);
  process.exit(2);
}

/**
 * Bun reads the default catalog from `workspaces.catalog` and named ones from
 * `workspaces.catalogs.<name>`; it also accepts both at the top level of the
 * root package.json. Names from either place count, as they do for Bun.
 */
function readCatalogs(manifest, ws) {
  const named = new Map();
  const add = (name, block) => {
    if (!block || typeof block !== 'object' || Array.isArray(block)) return;
    const names = named.get(name) ?? new Set();
    for (const key of Object.keys(block)) names.add(key);
    named.set(name, names);
  };
  add('default', ws.catalog);
  add('default', manifest.catalog);
  for (const source of [ws.catalogs, manifest.catalogs]) {
    for (const [name, block] of Object.entries(source ?? {})) add(name, block);
  }
  return named;
}

const catalogs = readCatalogs(rootManifest, workspaces);

// Directories the workspace globs exclude (e.g. "!apps/desktop", which keeps
// its own npm graph) are not Bun workspace members and cannot use catalog:.
const excluded = new Set(
  workspaces.packages.filter((p) => p.startsWith('!')).map((p) => resolve(repoRoot, p.slice(1)))
);
const packageFiles = [
  ...globSync(join(repoRoot, 'packages/*/package.json')),
  ...globSync(join(repoRoot, 'apps/*/package.json')),
].filter((file) => !excluded.has(dirname(resolve(file))));
if (!packageFiles.length) {
  process.stderr.write(`no workspace packages found under ${repoRoot}\n`);
  process.exit(2);
}

const BUILTINS = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
/**
 * Import specifiers in a source file.
 *
 * The static forms are anchored to the START OF A LINE, which matters more than
 * it looks. A loose `/(?:from|import)\s*['"]([^'"]+)['"]/` also matches import
 * statements written INSIDE string literals — and `src/assets.ts` legitimately
 * contains `"import 'fast-text-encoding'"` as documentation of what the RN
 * entry point must install. The first version of this tool duly reported
 * `fast-text-encoding` as an undeclared dependency of a package that never
 * imports it. A scanner that reads code inside strings invents work.
 */
function importsIn(text) {
  const found = [];
  const patterns = [
    /^\s*import\s+[^'"\n]*from\s*['"]([^'"\n]+)['"]/gm, // import x from 'y'
    /^\s*import\s*['"]([^'"\n]+)['"]/gm, // import 'y'
    /^\s*export\s+[^'"\n]*from\s*['"]([^'"\n]+)['"]/gm, // export … from 'y'
    /\bimport\(\s*['"]([^'"\n]+)['"]/g, // await import('y')
    /\brequire\(\s*['"]([^'"\n]+)['"]/g, // require('y')
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) found.push(match[1]);
  }
  return found;
}

/** `three/webgpu` → `three`; `@types/three/src/x` → `@types/three`. */
const packageOf = (specifier) => {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
};

const problems = [];
let checkedPackages = 0;
let checkedImports = 0;

for (const file of packageFiles) {
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  const dir = dirname(file);
  const label = manifest.name ?? dir;
  checkedPackages += 1;

  const declared = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
    ...manifest.optionalDependencies,
  };

  // ---- check 1: every catalog: reference resolves -------------------------
  for (const [name, range] of Object.entries(declared)) {
    if (typeof range !== 'string' || !range.startsWith('catalog:')) continue;
    const which = range.slice('catalog:'.length) || 'default';
    const catalog = catalogs.get(which);
    if (!catalog) {
      problems.push(`${label}: "${name}": "${range}" — no catalog named '${which}' in package.json workspaces`);
    } else if (!catalog.has(name)) {
      problems.push(
        `${label}: "${name}": "${range}" — '${name}' is not in the ` +
          `${which === 'default' ? 'workspaces.catalog' : `workspaces.catalogs.${which}`} block. ` +
          'bun install --frozen-lockfile will fail.'
      );
    }
  }

  // ---- check 2: every bare import is declared -----------------------------
  const sources = globSync(join(dir, '**/*.{ts,tsx,mts,mjs,js,jsx}'), {
    exclude: (path) => /node_modules|[/\\]\.types[/\\]|[/\\]\.probe[/\\]|[/\\]dist[/\\]/.test(path),
  });
  const seen = new Set();
  for (const source of sources) {
    const text = readFileSync(source, 'utf8');
    for (const specifier of importsIn(text)) {
      if (specifier.startsWith('.') || specifier.startsWith('/')) continue;
      checkedImports += 1;
      const name = packageOf(specifier);
      // Any `node:`-prefixed specifier is a builtin. `builtinModules` omits the
      // prefix-only ones (`node:test`, `node:sqlite`, …), so testing membership
      // alone reports `node:test` as an undeclared package — which this tool
      // did on its first run.
      if (specifier.startsWith('node:') || BUILTINS.has(specifier) || BUILTINS.has(name)) continue;
      if (name === manifest.name) continue;
      if (declared[name]) continue;
      const key = `${label}:${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      problems.push(
        `${label}: imports '${specifier}' but does not declare '${name}' — ` +
          'it works only while something else hoists it'
      );
    }
  }
}

process.stdout.write(
  `\nchecked ${checkedPackages} package(s), ${checkedImports} bare import(s), ` +
    `${[...catalogs.values()].reduce((n, c) => n + c.size, 0)} catalog entries\n`
);

if (problems.length) {
  process.stderr.write(`\n${problems.length} problem(s):\n`);
  for (const problem of problems) process.stderr.write(`  - ${problem}\n`);
  process.exit(1);
}
process.stdout.write('  all catalog references resolve; all bare imports are declared\n');
