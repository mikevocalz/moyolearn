// The importer-scoped `react-native` → Tron web host rule (tooling/tron-host).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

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

// The host itself, rendered through the real Vite + Tron-host pipeline under
// jsdom (tron-host/fixtures/host-fixture.tsx reports facts as JSON).
test('the web host renders resets, keeps its element, and guards disabled links', () => {
  const out = execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL('./tron-host/dom-check.mjs', import.meta.url)),
      fileURLToPath(new URL('./tron-host/fixtures/host-fixture.tsx', import.meta.url)),
      '--jsdom',
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const facts = JSON.parse(out.trim().split('\n').at(-1));

  // The <button> and <span> resets reach the DOM (they were keyed wrongly and
  // silently dropped: StyleSheet.create keeps `box$raw`, not `box`).
  assert.equal(facts.buttonTag, 'BUTTON');
  assert.equal(facts.buttonDisplay, 'flex');
  assert.equal(facts.buttonAppearance, 'none');
  assert.equal(facts.rootTextTag, 'SPAN');
  assert.equal(facts.rootTextWhiteSpace, 'pre-wrap');
  assert.equal(facts.nestedTextHasClass, true);

  // A Tron Button (accessibilityRole="button") inside a host Pressable is a
  // <div role="button">, on the server and the client, and still presses alone.
  assert.equal(facts.ssrInnerTag, 'DIV');
  assert.equal(facts.nestedButtons, 0);
  assert.equal(facts.innerTag, 'DIV');
  assert.equal(facts.innerRole, 'button');
  assert.deepEqual(facts.pressesAfterInner, { outer: 0, inner: 1, link: 0, off: 0 });

  // href → <a href> that navigates; an explicit role is kept.
  assert.equal(facts.ssrHrefTag, 'A');
  assert.equal(facts.ssrHrefRole, 'button');
  assert.equal(facts.linkTag, 'A');
  assert.equal(facts.linkHref, '#moved');
  assert.equal(facts.linkRole, 'button');
  assert.equal(facts.linkNotPrevented, true);
  assert.equal(facts.hashAfterLink, '#moved');

  // A disabled link prevents the navigation, from itself and its label.
  assert.equal(facts.offLinkTag, 'A');
  assert.equal(facts.offLinkNotPrevented, false);
  assert.equal(facts.offLabelNotPrevented, false);
  assert.equal(facts.hashAfterOffLink, '#moved');
  assert.equal(facts.presses.off, 0);

  // A landmark role still picks its element.
  assert.equal(facts.itemTag, 'LI');
});
