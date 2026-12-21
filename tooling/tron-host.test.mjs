// The importer-scoped `react-native` → Tron web host rule (tooling/tron-host).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { shouldUseHost, rewriteSource, withClientDirective, HOST } = require('./tron-host/shared.cjs');
const { withTronHost } = require('./tron-host/metro.cjs');
const loader = require('./tron-host/turbopack-loader.cjs');

const TRON = '/repo/node_modules/@nyc-tron/ui/dist/components/Button.js';
const APP = '/repo/packages/app/components/PlanCard.tsx';

test('only @nyc-tron importers are redirected', () => {
  assert.equal(shouldUseHost('react-native', TRON), true);
  assert.equal(shouldUseHost('react-native-web', TRON), true);
  assert.equal(shouldUseHost('react-native', APP), false);
  assert.equal(shouldUseHost('react-native-svg', TRON), false);
  assert.equal(shouldUseHost('react-native', '/repo/node_modules/react-native-web/dist/index.js'), false);
});

test('the source rewrite replaces whole specifiers only', () => {
  const code = [
    'import { View, Text } from "react-native";',
    "import { jsx } from 'react/jsx-runtime';",
    'import Svg from "react-native-svg";',
    'export { Platform } from "react-native";',
    'const rn = require("react-native");',
    'import "react-native";',
  ].join('\n');
  const out = rewriteSource(code);
  assert.match(out, new RegExp(`from "${HOST}";\\n`));
  assert.match(out, /from "react-native-svg"/);
  assert.match(out, new RegExp(`export \\{ Platform \\} from "${HOST}"`));
  assert.match(out, new RegExp(`require\\("${HOST}"\\)`));
  assert.match(out, new RegExp(`import "${HOST}"`));
  assert.equal(loader.call({ resourcePath: '/x/other.js' }, code), out);
});

test('component modules become client modules; pure modules do not', () => {
  const dist = '/repo/node_modules/@nyc-tron/ui/dist/components';
  assert.match(withClientDirective('x', `${dist}/Button.js`), /^"use client";\n/);
  assert.equal(withClientDirective('x', `${dist}/feedback/toast-model.js`), 'x');
  assert.equal(withClientDirective('x', `${dist}/styles.js`), 'x');
  assert.equal(withClientDirective('"use client";\nx', `${dist}/Card.js`), '"use client";\nx');
  assert.equal(withClientDirective('x', '/repo/node_modules/@nyc-tron/core/dist/index.js'), 'x');
});

test('the Metro resolver redirects on web only', () => {
  const seen = [];
  const next = (_ctx, name, platform) => (seen.push([name, platform]), name);
  const resolve = withTronHost(next);
  assert.equal(resolve({ originModulePath: TRON }, 'react-native', 'web'), HOST);
  assert.equal(resolve({ originModulePath: TRON }, 'react-native', 'ios'), 'react-native');
  assert.equal(resolve({ originModulePath: APP }, 'react-native', 'web'), 'react-native');
});
