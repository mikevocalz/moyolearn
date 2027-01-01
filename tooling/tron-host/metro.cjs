/**
 * Metro (apps/mobile): on the WEB platform only, `react-native` imported from
 * inside node_modules/@nyc-tron/** resolves to the Tron web host, so Expo web
 * renders the same semantic DOM as Next and Vite. iOS and Android keep real
 * react-native, where Uniwind reads `className`.
 *
 * SOT: tooling/tron-host/shared.cjs
 */
'use strict';

const { HOST, shouldUseHost } = require('./shared.cjs');

/** Wrap a Metro `resolveRequest`. */
function withTronHost(next) {
  return (context, moduleName, platform) => {
    const resolve = next ?? context.resolveRequest;
    if (platform === 'web' && shouldUseHost(moduleName, context.originModulePath)) {
      return resolve(context, HOST, platform);
    }
    return resolve(context, moduleName, platform);
  };
}

module.exports = { withTronHost };
