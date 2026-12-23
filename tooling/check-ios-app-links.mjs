#!/usr/bin/env node
// Name every dynamic library the built simulator app loads but does not carry.
// SOT: .github/workflows/ios-native.yml (runs after the iOS simulator build)
// SOT-KEYWORDS: ios dyld library missing rpath embed framework otool
//
// A Mach-O dependency that resolves nowhere makes dyld exit the app at launch
// (RBSProcessExitStatus domain dyld(6) code 1) before any app code or log runs,
// so the runtime check only sees "app is not running". libdav1d was one such
// library. This reads each binary's load commands with otool and resolves its
// @rpath, @executable_path and @loader_path dependencies against the app, so
// the build step names the library instead of a 50-minute runtime run.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Load commands from `otool -l`. Returns { dylibs: [{ name, weak }], rpaths }.
export function parseLoadCommands(text) {
  const dylibs = []; const rpaths = [];
  const blocks = text.split(/\n(?=Load command \d+)/);
  for (const block of blocks) {
    const cmd = /^\s*cmd (\S+)/m.exec(block)?.[1];
    if (!cmd) continue;
    if (cmd === 'LC_RPATH') {
      const path = /^\s*path (.+?) \(offset \d+\)/m.exec(block)?.[1];
      if (path) rpaths.push(path);
    } else if (['LC_LOAD_DYLIB', 'LC_LOAD_WEAK_DYLIB', 'LC_REEXPORT_DYLIB', 'LC_LAZY_LOAD_DYLIB', 'LC_LOAD_UPWARD_DYLIB'].includes(cmd)) {
      const name = /^\s*name (.+?) \(offset \d+\)/m.exec(block)?.[1];
      if (name) dylibs.push({ name, weak: cmd === 'LC_LOAD_WEAK_DYLIB' });
    }
  }
  return { dylibs, rpaths };
}

const expand = (path, { executableDir, loaderDir }) => path
  .replace(/^@executable_path(?=\/|$)/, executableDir)
  .replace(/^@loader_path(?=\/|$)/, loaderDir);

// Candidate locations for one dependency, in dyld's order. System paths are
// the simulator runtime's, not the host's, so they are not checked here.
export function candidatePaths(name, { executableDir, loaderDir, rpaths }) {
  if (name.startsWith('@rpath/')) {
    const rest = name.slice('@rpath/'.length);
    return rpaths.map((rpath) => join(expand(rpath, { executableDir, loaderDir }), rest));
  }
  if (name.startsWith('@executable_path/') || name.startsWith('@loader_path/')) {
    return [expand(name, { executableDir, loaderDir })];
  }
  return null;
}

function machOFiles(app) {
  const files = [join(app, basename(app, '.app'))];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      const stat = statSync(path);
      if (entry.endsWith('.framework')) {
        const binary = join(path, entry.slice(0, -'.framework'.length));
        if (existsSync(binary)) files.push(binary);
        walk(join(path, 'Frameworks'));
      } else if (entry.endsWith('.dylib') && stat.isFile()) {
        files.push(path);
      } else if (stat.isDirectory() && !entry.endsWith('.bundle')) {
        walk(path);
      }
    }
  };
  walk(join(app, 'Frameworks'));
  return files;
}

export function findMissing(app, { loadCommands = (file) => {
  const out = spawnSync('otool', ['-l', file], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (out.status !== 0) throw new Error(`otool -l failed for ${file}: ${out.stderr}`);
  return out.stdout;
}, exists = existsSync, files = machOFiles(app) } = {}) {
  const executableDir = resolve(app);
  const parsed = new Map(files.map((file) => [file, parseLoadCommands(loadCommands(file))]));
  // dyld searches the loading image's LC_RPATHs, then those of the images that
  // loaded it; the main executable's apply to every framework it loads.
  const mainRpaths = parsed.get(files[0])?.rpaths ?? [];
  const missing = [];
  for (const [file, { dylibs, rpaths }] of parsed) {
    const loaderDir = dirname(file);
    for (const { name, weak } of dylibs) {
      if (weak) continue;
      const candidates = candidatePaths(name, {
        executableDir, loaderDir, rpaths: file === files[0] ? rpaths : [...rpaths, ...mainRpaths],
      });
      if (candidates && !candidates.some((candidate) => exists(candidate))) {
        missing.push({ binary: file.slice(executableDir.length + 1) || basename(file), library: name });
      }
    }
  }
  return missing;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = process.argv[2];
  if (!app || !existsSync(app)) {
    console.error('Usage: node tooling/check-ios-app-links.mjs <path/to/App.app>');
    process.exit(2);
  }
  const missing = findMissing(app);
  if (missing.length) {
    console.error(`${missing.length} required dynamic librar${missing.length === 1 ? 'y is' : 'ies are'} not in ${basename(app)}; dyld would exit the app at launch:`);
    for (const { binary, library } of missing) console.error(`  ${library}  (loaded by ${binary})`);
    process.exit(1);
  }
  console.log(`Every non-system dynamic library ${basename(app)} loads resolves inside the app.`);
}
