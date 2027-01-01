import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const script = new URL('./patch-expo-image-avif-dependency.mjs', import.meta.url).pathname;

test('removes the unembedded libdav1d dependency while retaining libavif', () => {
  const directory = mkdtempSync(join(tmpdir(), 'expo-image-spm-'));
  try {
    const path = join(directory, 'spm.config.json');
    writeFileSync(path, JSON.stringify({
      products: [{
        name: 'ExpoImage',
        spmPackages: [
          {
            productName: 'libavif',
            manifestPatches: [
              { find: '.package(url: "libaom")', replace: '.package(url: "libdav1d")' },
              { find: 'dependencies: ["libaom"]', replace: 'dependencies: ["libdav1d"]' },
            ],
          },
          { productName: 'libdav1d' },
        ],
        targets: [{ dependencies: ['React', 'libavif', 'libdav1d'] }],
      }],
    }, null, 2));
    const first = spawnSync(process.execPath, [script, path], { encoding: 'utf8' });
    assert.equal(first.status, 0, first.stderr);
    const config = JSON.parse(readFileSync(path, 'utf8'));
    const product = config.products[0];
    assert.deepEqual(product.spmPackages.map((item) => item.productName), ['libavif']);
    assert.equal(product.spmPackages[0].manifestPatches, undefined);
    assert.deepEqual(product.targets[0].dependencies, ['React', 'libavif']);
    assert.equal(JSON.stringify(product).includes('libdav1d'), false);

    const second = spawnSync(process.execPath, [script, path], { encoding: 'utf8' });
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /already uses the libaom fallback/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
