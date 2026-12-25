// tooling/check-tron-ui.mjs — the NYC-Tron / @acme/ui/html boundary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rawElements, foreignControls, badTronSpecifiers, barrelPrimitives, run,
} from './check-tron-ui.mjs';

const EXPORTS = { '.': {}, './components/Button': {}, './components/feedback/Badge': {} };

test('raw form and press elements are caught, comments are not', () => {
  const src = '// a real <button> lives in the html layer\nconst a = <button onClick={f}>x</button>;\nconst b = <input type="file" />;';
  assert.deepEqual(rawElements(src).map((h) => h.what), ['<button>', '<input>']);
  assert.deepEqual(rawElements('const ok = <Button title="x" />;'), []);
});

test('react-native press/input controls are refused outside platform forks', () => {
  const src = "import { Pressable, View } from 'react-native';\nimport { toast } from 'sonner';";
  assert.deepEqual(foreignControls(src, 'a/x.tsx').map((h) => h.what), [
    'Pressable from react-native',
    'sonner (toasts are Tron\'s — notify())',
  ]);
  assert.deepEqual(foreignControls("import { TextInput } from 'react-native';", 'a/x.native.tsx'), []);
  assert.deepEqual(foreignControls("import { View, ScrollView } from 'react-native';", 'a/x.tsx'), []);
});

test('Tron imports must be declared subpaths', () => {
  const src = [
    "import { Button } from '@nyc-tron/ui/components/Button';",
    "import { Card } from '@nyc-tron/ui';",
    "import { X } from '@nyc-tron/ui/dist/components/Card.js';",
  ].join('\n');
  assert.deepEqual(badTronSpecifiers(src, EXPORTS).map((h) => h.what), [
    '@nyc-tron/ui (import the exact subpath)',
    '@nyc-tron/ui/dist/components/Card.js (not in @nyc-tron/ui exports)',
  ]);
});

test('the barrel may not re-export a deleted primitive', () => {
  const index = "export { notify, Toaster } from './notify';\nexport { Button, type ButtonProps } from './Button';";
  assert.deepEqual(barrelPrimitives(index).map((h) => h.what), ['Button']);
});

test('the repository passes', () => {
  const { problems } = run();
  assert.deepEqual(problems, []);
});
