// Reads Bun's text lockfile (bun.lock) from Node. The file is JSONC: JSON with
// trailing commas (and, in principle, comments). Only those two extensions are
// removed, outside string literals; anything else must already be valid JSON.
import { readFileSync } from 'node:fs';

export function parseBunLock(source) {
  let out = '';
  let inString = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      out += ch;
      if (ch === '\\') { out += source[i + 1] ?? ''; i += 1; } else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === '/' && source[i + 1] === '/') { while (i < source.length && source[i] !== '\n') i += 1; out += '\n'; continue; }
    if (ch === '/' && source[i + 1] === '*') { const end = source.indexOf('*/', i + 2); i = end < 0 ? source.length : end + 1; continue; }
    if (ch === ',') {
      let j = i + 1;
      while (j < source.length && /\s/.test(source[j])) j += 1;
      if (source[j] === '}' || source[j] === ']') continue;
    }
    out += ch;
  }
  const lock = JSON.parse(out);
  if (!lock || typeof lock !== 'object' || Array.isArray(lock) || typeof lock.lockfileVersion !== 'number') {
    throw new Error('bun.lock: not a Bun text lockfile');
  }
  return lock;
}

export function readBunLock(path) {
  return parseBunLock(readFileSync(path, 'utf8'));
}

// Every resolved package as { key, name, version, spec }, where spec is the
// "name@version" (or "name@file:...", "name@workspace:...") Bun records first.
export function lockedPackages(lock) {
  return Object.entries(lock.packages ?? {}).map(([key, entry]) => {
    const spec = Array.isArray(entry) ? String(entry[0] ?? '') : '';
    const at = spec.indexOf('@', 1);
    return { key, spec, name: at > 0 ? spec.slice(0, at) : spec, version: at > 0 ? spec.slice(at + 1) : '' };
  });
}
