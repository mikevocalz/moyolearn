import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * The fixture mirrors the real layout: `@acme/ui` exposes only `./html`, and
 * `@acme/app` exposes its index, the product components barrel and features.
 */
function fixture(root) {
  const ui = join(root, 'packages/ui');
  mkdirSync(join(ui, 'html'), { recursive: true });
  writeFileSync(join(ui, 'package.json'), JSON.stringify({ exports: { './html': './html/index.tsx' } }));
  writeFileSync(join(ui, 'html/index.tsx'), "export { View } from './tw';");
  writeFileSync(join(ui, 'html/tw.tsx'), 'export const View = null;');

  const app = join(root, 'packages/app');
  mkdirSync(join(app, 'features/tutor'), { recursive: true });
  mkdirSync(join(app, 'components'), { recursive: true });
  writeFileSync(join(app, 'package.json'), JSON.stringify({
    exports: { '.': './index.ts', './components': './components/index.ts', './features/*': './features/*' },
  }));
  writeFileSync(join(app, 'index.ts'), 'export {};');
  writeFileSync(join(app, 'components/index.ts'), "export { Button } from './Button';");
  writeFileSync(join(app, 'components/Button.tsx'), 'export const Button = null;');
  writeFileSync(join(app, 'features/tutor/local.native.ts'), 'export const local = true;');
  writeFileSync(join(app, 'features/tutor/local.web.ts'), 'export const local = false;');
}

const check = (root) => spawnSync(process.execPath,
  [join(import.meta.dirname, 'check-barrels.mjs'), root], { encoding: 'utf8' });

test('export patterns reach platform forks while private modules remain checked', () => {
  const root = mkdtempSync(join(tmpdir(), 'moyo-barrels-'));
  try {
    fixture(root);
    assert.equal(check(root).status, 0);
    writeFileSync(join(root, 'packages/app/components/private.ts'), 'export const privateValue = true;');
    const result = check(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /packages\/app\/components\/private\.ts/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('an html module the barrel does not reach is an orphan too', () => {
  const root = mkdtempSync(join(tmpdir(), 'moyo-barrels-'));
  try {
    fixture(root);
    writeFileSync(join(root, 'packages/ui/html/private.tsx'), 'export const privateValue = true;');
    const result = check(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /packages\/ui\/html\/private\.tsx/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
