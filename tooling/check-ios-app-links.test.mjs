// SOT: tooling/check-ios-app-links.mjs
// SOT-KEYWORDS: ios dyld library missing rpath embed framework otool tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidatePaths, findMissing, parseLoadCommands } from './check-ios-app-links.mjs';

const lc = (cmd, field, value) => `Load command 1\n          cmd ${cmd}\n      cmdsize 56\n         ${field} ${value} (offset 12)\n`;

test('reads required, weak and rpath load commands from otool -l', () => {
  const parsed = parseLoadCommands([
    lc('LC_LOAD_DYLIB', 'name', '@rpath/libdav1d.framework/libdav1d'),
    lc('LC_LOAD_WEAK_DYLIB', 'name', '@rpath/Optional.framework/Optional'),
    lc('LC_RPATH', 'path', '@executable_path/Frameworks'),
    lc('LC_LOAD_DYLIB', 'name', '/usr/lib/libSystem.B.dylib'),
  ].join(''));
  assert.deepEqual(parsed.dylibs, [
    { name: '@rpath/libdav1d.framework/libdav1d', weak: false },
    { name: '@rpath/Optional.framework/Optional', weak: true },
    { name: '/usr/lib/libSystem.B.dylib', weak: false },
  ]);
  assert.deepEqual(parsed.rpaths, ['@executable_path/Frameworks']);
});

test('resolves @rpath against each rpath and leaves system paths alone', () => {
  const where = { executableDir: '/A/Moyo.app', loaderDir: '/A/Moyo.app/Frameworks/X.framework', rpaths: ['@executable_path/Frameworks', '@loader_path/Frameworks'] };
  assert.deepEqual(candidatePaths('@rpath/Y.framework/Y', where), ['/A/Moyo.app/Frameworks/Y.framework/Y', '/A/Moyo.app/Frameworks/X.framework/Frameworks/Y.framework/Y']);
  assert.equal(candidatePaths('/System/Library/Frameworks/UIKit.framework/UIKit', where), null);
});

test('names a library the app loads but does not embed, and ignores weak ones', () => {
  const app = '/A/Moyo.app';
  const files = [`${app}/Moyo`, `${app}/Frameworks/ExpoImage.framework/ExpoImage`];
  const commands = {
    [files[0]]: lc('LC_RPATH', 'path', '@executable_path/Frameworks') + lc('LC_LOAD_DYLIB', 'name', '@rpath/ExpoImage.framework/ExpoImage'),
    [files[1]]: lc('LC_LOAD_DYLIB', 'name', '@rpath/libdav1d.framework/libdav1d') + lc('LC_LOAD_WEAK_DYLIB', 'name', '@rpath/Gone.framework/Gone'),
  };
  const present = new Set([files[1]]);
  const missing = findMissing(app, { files, loadCommands: (file) => commands[file], exists: (path) => present.has(path) });
  assert.deepEqual(missing, [{ binary: 'Frameworks/ExpoImage.framework/ExpoImage', library: '@rpath/libdav1d.framework/libdav1d' }]);
  present.add(`${app}/Frameworks/libdav1d.framework/libdav1d`);
  assert.deepEqual(findMissing(app, { files, loadCommands: (file) => commands[file], exists: (path) => present.has(path) }), []);
});
