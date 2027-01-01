/**
 * Vite (web-vite, storybook): resolve `react-native` to the Tron web host when
 * the importer is inside node_modules/@nyc-tron/**.
 *
 * vite-plugin-react-native-web aliases `react-native` → `react-native-web`
 * BEFORE any resolveId hook runs, so both spellings are matched here.
 * `@nyc-tron/ui` is also excluded from dependency pre-bundling: the optimizer
 * runs its own resolver and would bake plain react-native-web into the kit.
 *
 * SOT: tooling/tron-host/shared.cjs
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { HOST, shouldUseHost } = require('./shared.cjs');

/** @returns {import('vite').Plugin} */
export function tronHost() {
  return {
    name: 'moyo:nyc-tron-web-host',
    enforce: 'pre',
    config: () => ({
      optimizeDeps: { exclude: ['@nyc-tron/ui'] },
      ssr: { noExternal: ['@nyc-tron/ui', '@nyc-tron/core'] },
    }),
    async resolveId(source, importer, options) {
      if (!shouldUseHost(source, importer)) return null;
      return this.resolve(HOST, importer, { ...options, skipSelf: true });
    },
  };
}

export default tronHost;
