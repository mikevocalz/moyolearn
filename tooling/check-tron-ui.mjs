#!/usr/bin/env node
// NYC-Tron is the UI library; @acme/ui/html is the semantic layer. Nothing else.
//
// Moyo moved off its own control kit onto NYC-Tron UI
// (https://github.com/mikevocalz/NYC-Tron-UI, release/v2-stable), keeping only
// the semantic HTML layer of its own (`@acme/ui/html`). This gate keeps it that
// way — the same promise apps in the Evolve repo make in their verify test:
//
//   1. Shared code renders no raw <button>/<input>/<select>/<textarea>/<option>.
//      Semantic elements come from @acme/ui/html; controls from @nyc-tron/ui.
//   2. Shared code takes no press/input control from `react-native` (platform
//      forks — .native/.ios/.android — excepted: they ARE the native control),
//      and no toast library but Tron's.
//   3. Every @nyc-tron/ui import is an exact subpath its exports map declares
//      (the package root exports five things; a deep `dist/` path skips the
//      platform conditions).
//   4. The deleted Moyo primitives stay deleted: no file by their names in
//      packages/app/components, and the barrel exports none of them.
//   5. tron-styles stays strings, not components: a .ts file with no JSX.
//
// SOT: docs/ui/nyc-tron.md · CONTRIBUTING.md (UI)
// SOT-KEYWORDS: nyc-tron tron ui gate semantic html button input controls
//               deleted primitives exports subpath verify
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');

/** Where shared UI code lives. packages/ui (the html layer itself) is the one place raw elements belong. */
export const SHARED_ROOTS = [
  'packages/app',
  'apps/web/app',
  'apps/web/components',
  'apps/web-vite/src',
  'apps/admin-vite/src',
  'apps/mobile/app',
  'apps/mobile/src',
  'apps/mobile/components',
];

/** The Moyo kit primitives NYC-Tron replaced. */
export const DELETED_PRIMITIVES = [
  'Button', 'IconButton', 'Card', 'Badge', 'Banner', 'EmptyState', 'ErrorMessage',
  'LoadingSkeleton', 'ProgressBar', 'StatCard', 'Toolbar', 'TabBar', 'SegmentedControl',
  'Select', 'Checkbox', 'Switch', 'Textarea', 'TextField', 'SearchBar', 'FormField',
  'FieldGroup', 'Collapsible', 'List', 'ListItem', 'Dialog', 'DialogCard', 'BottomSheet',
  'SheetSurface', 'Lightbox', 'Toast', 'ToastCard', 'Avatar', 'DataTable', 'FilterBar',
  'DropZone', 'InspectorSection', 'Menu', 'Slider',
];
/** File stems (form.tsx held useAppForm & co., now Tron's forms/app-form). */
const DELETED_FILES = [...DELETED_PRIMITIVES.filter((n) => !['ListItem', 'DialogCard', 'SheetSurface'].includes(n)), 'form'];

const RAW_ELEMENT = /<(button|input|select|textarea|option)\b/g;
const RN_CONTROLS = ['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback', 'Button', 'TextInput', 'Switch'];
const PLATFORM_FORK = /\.(native|ios|android)\.tsx?$/;

/** Blank comments, keeping line numbers (a comment naming <button> is not one). */
export const stripComments = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, (m, lead) => lead + ' '.repeat(m.length - lead.length));

const lineOf = (source, index) => source.slice(0, index).split('\n').length;

/** Rule 1 — raw form/press elements. */
export function rawElements(source) {
  const code = stripComments(source);
  return [...code.matchAll(RAW_ELEMENT)].map((m) => ({ line: lineOf(code, m.index), what: `<${m[1]}>` }));
}

/** Rule 2 — controls from react-native, toasts from anything but Tron. */
export function foreignControls(source, file) {
  const out = [];
  const code = stripComments(source);
  for (const m of code.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]react-native['"]/g)) {
    if (PLATFORM_FORK.test(file) || /^\s*type\b/.test(m[0].slice(6))) continue;
    for (const raw of m[1].split(',')) {
      const name = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0];
      if (RN_CONTROLS.includes(name) && !/^\s*type\s/.test(raw)) {
        out.push({ line: lineOf(code, m.index), what: `${name} from react-native` });
      }
    }
  }
  for (const m of code.matchAll(/from\s*['"](sonner|sonner-native)['"]/g)) {
    out.push({ line: lineOf(code, m.index), what: `${m[1]} (toasts are Tron's — notify())` });
  }
  return out;
}

/** Rule 3 — @nyc-tron/ui specifiers must be declared exports. */
export function badTronSpecifiers(source, exportsMap) {
  const out = [];
  const code = stripComments(source);
  for (const m of code.matchAll(/from\s*['"](@nyc-tron\/ui(?:\/[^'"]*)?)['"]/g)) {
    const spec = m[1];
    const key = spec === '@nyc-tron/ui' ? '.' : `.${spec.slice('@nyc-tron/ui'.length)}`;
    if (key === '.') out.push({ line: lineOf(code, m.index), what: `${spec} (import the exact subpath)` });
    else if (!(key in exportsMap)) out.push({ line: lineOf(code, m.index), what: `${spec} (not in @nyc-tron/ui exports)` });
  }
  return out;
}

/** Rule 4b — barrel names. */
export function barrelPrimitives(indexSource) {
  const out = [];
  for (const m of indexSource.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g)) {
    for (const raw of m[1].split(',')) {
      const name = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()?.trim();
      if (name && DELETED_PRIMITIVES.includes(name)) out.push({ line: lineOf(indexSource, m.index), what: name });
    }
  }
  return out;
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

export function run(root = ROOT) {
  const problems = [];
  const report = (file, hits) => {
    for (const hit of hits) problems.push(`  ${relative(root, file)}:${hit.line}  ${hit.what}`);
  };
  const tronPkg = join(root, 'node_modules/@nyc-tron/ui/package.json');
  const exportsMap = existsSync(tronPkg) ? JSON.parse(readFileSync(tronPkg, 'utf8')).exports ?? {} : {};
  let files = 0;
  for (const dir of SHARED_ROOTS) {
    for (const file of walk(join(root, dir))) {
      files++;
      const source = readFileSync(file, 'utf8');
      if (file.endsWith('.tsx')) report(file, rawElements(source));
      report(file, foreignControls(source, file));
      report(file, badTronSpecifiers(source, exportsMap));
    }
  }
  const kit = join(root, 'packages/app/components');
  const present = existsSync(kit) ? readdirSync(kit) : [];
  for (const stem of DELETED_FILES) {
    for (const entry of present) {
      if (entry === `${stem}.tsx` || entry === `${stem}.ts` || entry.startsWith(`${stem}.`)) {
        problems.push(`  packages/app/components/${entry}  a deleted Moyo primitive is back — use NYC-Tron's ${stem}`);
      }
    }
  }
  const index = join(kit, 'index.ts');
  if (existsSync(index)) report(index, barrelPrimitives(readFileSync(index, 'utf8')));
  const styles = join(kit, 'tron-styles.ts');
  if (!existsSync(styles)) {
    problems.push('  packages/app/components/tron-styles.ts  missing — Moyo\'s looks for Tron controls live there');
  } else if (/<[A-Z][A-Za-z.]*[\s/>]|from ['"]react['"]/.test(stripComments(readFileSync(styles, 'utf8')))) {
    problems.push('  packages/app/components/tron-styles.ts  renders JSX or imports React — it is class strings, not components');
  }
  return { problems, files };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { problems, files } = run();
  if (problems.length) {
    console.error(
      `\ncheck-tron-ui — ${problems.length} problem(s). Controls come from @nyc-tron/ui (exact subpaths),\n` +
        'semantic elements from @acme/ui/html, Moyo\'s look from tron-styles (docs/ui/nyc-tron.md).\n\n' +
        problems.join('\n') +
        '\n',
    );
    process.exit(1);
  }
  console.log(`tron-ui OK — ${files} shared files use @nyc-tron/ui controls and @acme/ui/html elements only`);
}
