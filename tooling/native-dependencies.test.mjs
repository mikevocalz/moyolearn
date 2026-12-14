import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const { overrides } = JSON.parse(read('package.json')).pnpm;
const mobile = JSON.parse(read('apps/mobile/package.json'));
const forge = JSON.parse(read('vendors/forge-source-lock.json'));
const runtime = overrides['react-native-nitro-modules'];

test('Nitro generator, core, runtime and Forge receipts agree', () => {
  assert.match(runtime, /^1\./);
  for (const name of ['nitrogen', 'nitro-core', 'react-native-nitro-modules']) {
    assert.equal(overrides[name], runtime);
    assert.ok(read('pnpm-workspace.yaml').includes('  ' + name + ': ' + runtime + '\n'));
    assert.equal(JSON.parse(read('node_modules/' + name + '/package.json')).version, runtime);
  }
  for (const key of ['board', 'bluetooth-v1']) {
    assert.equal(forge[key].nitrogen, runtime);
    assert.equal(forge[key].runtime, runtime);
  }
});

for (const [name, spec] of Object.entries({ ...mobile.dependencies, ...overrides })) {
  if (!spec.startsWith('file:') || !/(-nitro-v1|nitro-forge-(board|bluetooth))/.test(spec)) continue;
  test(name + ' uses the host Nitro version', () => {
    const archive = new URL('../vendors/' + spec.split('/').pop(), import.meta.url);
    const pkg = JSON.parse(execFileSync('tar', ['xOf', fileURLToPath(archive), 'package/package.json']));
    assert.equal(pkg.name, name);
    const deps = { ...pkg.peerDependencies, ...pkg.devDependencies };
    assert.equal(deps['react-native-nitro-modules'], runtime);
    assert.equal(deps['nitro-core'], runtime);
    if (deps.nitrogen) assert.equal(deps.nitrogen, runtime);
  });
}

test('installed React Native matches Expo and both OTA runtime IDs agree', () => {
  const matrix = JSON.parse(read('node_modules/expo/bundledNativeModules.json'));
  assert.equal(JSON.parse(read('node_modules/react-native/package.json')).version, matrix['react-native']);
  const runtimeId = read('apps/mobile/app.config.ts').match(/runtimeVersion: '([^']+)'/)[1];
  assert.ok(read('apps/mobile/android/app/src/main/res/values/strings.xml')
    .includes('name="expo_runtime_version">' + runtimeId + '</string>'));
});
