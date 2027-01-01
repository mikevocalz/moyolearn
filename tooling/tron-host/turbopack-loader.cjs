/**
 * Turbopack (apps/web, `next build` / `next dev`): Turbopack's resolveAlias is
 * global and cannot be keyed on the importer, so the same rule is applied as a
 * loader on @nyc-tron's own files instead — their `react-native` imports are
 * rewritten to the Tron web host before Turbopack resolves them.
 *
 * Wired in apps/web/next.config.ts under `turbopack.rules`, conditioned on the
 * file path, so it never touches any other module.
 *
 * It also marks Tron's component modules "use client" (see shared.cjs).
 *
 * SOT: tooling/tron-host/shared.cjs
 */
'use strict';

const { rewriteSource, withClientDirective } = require('./shared.cjs');

module.exports = function tronHostLoader(source) {
  return withClientDirective(rewriteSource(String(source)), this?.resourcePath ?? '');
};
