// One guarded entry into react-native-executorch for every on-device model.
//
// WHY A LAZY REQUIRE, NOT AN IMPORT: since 1.0 the package installs its JSI host
// object while its entry module evaluates and THROWS there when the native side
// is absent. visionOS builds do not link it (apps/mobile/react-native.config.js),
// so a top-level import would take the whole module graph down at boot instead of
// reporting "unsupported" on the one feature that needed it. 0.9 exported an
// `isAvailable` flag for this; 1.0 has none, so availability is "did it load".
//
// Telemetry: 1.0 sends anonymous download analytics to Software Mansion unless
// the app opts out. This is a children's product, and model downloads are the
// only place executorch talks to the network, so it is switched off here, before
// any caller can reach `download()`.
// SOT: node_modules/react-native-executorch/src/native/bridge.ts, src/fetcher/telemetry.ts
// SOT-KEYWORDS: executorch runtime lazy require availability visionos telemetry opt-out
type Executorch = typeof import('react-native-executorch');

let loaded: Executorch | null | undefined;

/** The executorch module, or `null` when this build has no native ExecuTorch. */
export function loadExecutorch(): Executorch | null {
  if (loaded !== undefined) return loaded;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose, see header.
    const executorch = require('react-native-executorch') as Executorch;
    executorch.setTelemetryEnabled(false);
    loaded = executorch;
  } catch {
    loaded = null;
  }
  return loaded;
}
