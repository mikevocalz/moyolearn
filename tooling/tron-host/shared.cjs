/**
 * The one rule every web bundler hook in this folder implements:
 *
 *   a module INSIDE node_modules/@nyc-tron/** that imports `react-native`
 *   (or `react-native-web`, once an alias has already rewritten it) gets
 *   `@acme/ui/html/tron-host` instead.
 *
 * Nothing else changes: app code, @acme/ui/html and every other package keep
 * plain react-native-web. Native builds never load these hooks.
 *
 * SOT: packages/ui/html/tron-host.web.tsx · docs/ui/nyc-tron.md
 */
'use strict';

const HOST = '@acme/ui/html/tron-host';
const TRON_IMPORTER = /[\\/]node_modules[\\/]@nyc-tron[\\/]/;
const RN_SPECIFIERS = new Set(['react-native', 'react-native-web']);

/** True when `importer` is a file shipped by an @nyc-tron package. */
function isTronImporter(importer) {
  return typeof importer === 'string' && TRON_IMPORTER.test(importer);
}

/** True when `source`, imported from `importer`, should resolve to the host. */
function shouldUseHost(source, importer) {
  return RN_SPECIFIERS.has(source) && isTronImporter(importer);
}

/**
 * Source rewrite for bundlers that cannot key an alias on the importer
 * (Turbopack): every static import/export/require of `react-native` in the
 * file becomes the host. Matches whole specifiers only, so
 * `react-native-svg` and `react-native/Libraries/...` are left alone.
 */
function rewriteSource(code) {
  return code.replace(
    /(\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(["'])react-native(?:-web)?\2/g,
    (_m, lead, quote) => `${lead}${quote}${HOST}${quote}`,
  );
}

/**
 * React Server Components: Tron's dist files carry no "use client" directive
 * (the kit targets React Native, where the directive means nothing), so a Next
 * server component rendering a Tron control would fail on its hooks. Component
 * modules get the directive prepended; pure modules (models, styles, types)
 * stay server-safe.
 */
function needsClientDirective(resourcePath) {
  const path = String(resourcePath).replace(/\\/g, '/');
  return (
    /\/node_modules\/@nyc-tron\/ui\/dist\/components\//.test(path) &&
    !/(?:-model|\.types|\/styles|\/choice-keys|\/option-groups)\.js$/.test(path)
  );
}

function withClientDirective(code, resourcePath) {
  if (!needsClientDirective(resourcePath)) return code;
  if (/^\s*["']use client["']/.test(code)) return code;
  return `"use client";\n${code}`;
}

module.exports = {
  HOST, TRON_IMPORTER, isTronImporter, shouldUseHost, rewriteSource,
  needsClientDirective, withClientDirective,
};
