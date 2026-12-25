// Renders NYC-Tron components through a Vite SSR build with the Tron web host
// on, then prints the HTML (the semantic-DOM evidence for docs/ui/nyc-tron.md).
// Usage: node tooling/tron-host/dom-check.mjs [fixture.tsx] [--jsdom]
// The fixture exports `render(): string`.
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';
import reactNativeWeb from 'vite-plugin-react-native-web';
import { tronHost } from './vite.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixture =
  process.argv[2] ?? fileURLToPath(new URL('./fixtures/dom-fixture.tsx', import.meta.url));
// Inside the repo so the externalised react/react-dom resolve from node_modules.
const outDir = mkdtempSync(join(root, 'node_modules', '.tron-dom-'));
await build({
  root,
  configFile: false,
  logLevel: 'error',
  plugins: [tronHost(), reactNativeWeb()],
  resolve: {
    alias: { 'solito/navigation': fileURLToPath(new URL('./fixtures/solito-navigation.ts', import.meta.url)) },
  },
  define: { 'process.env.EXPO_OS': '"web"' },
  // Bundle everything but React itself, exactly like web-vite's prerender.
  ssr: { noExternal: true, external: ['react', 'react-dom', 'react/jsx-runtime'] },
  build: { ssr: fixture, outDir, emptyOutDir: true, minify: false, rollupOptions: { output: { entryFileNames: 'fixture.mjs' } } },
});
if (process.argv.includes('--jsdom')) {
  // A browser DOM for the client render: overlays (Dialog, Sheet) portal into
  // document.body after mount, which server rendering never produces.
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    pretendToBeVisual: true,
    // A real origin so fragment navigation (an <a href="#…"> click) works.
    url: 'http://localhost/',
  });
  globalThis.window = dom.window;
  for (const key of Object.getOwnPropertyNames(dom.window)) {
    if (!(key in globalThis)) {
      try {
        globalThis[key] = dom.window[key];
      } catch {
        // read-only globals stay Node's
      }
    }
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  dom.window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  globalThis.matchMedia = dom.window.matchMedia;
  const mod = await import(pathToFileURL(join(outDir, 'fixture.mjs')).href);
  process.stdout.write(`${await mod.mount(dom.window.document.getElementById('root'))}\n`);
} else {
  const mod = await import(pathToFileURL(join(outDir, 'fixture.mjs')).href);
  process.stdout.write(`${mod.render()}\n`);
}
