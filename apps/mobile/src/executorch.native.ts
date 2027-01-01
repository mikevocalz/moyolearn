// ExecuTorch bootstrap, evaluated once from app/_layout.tsx before any screen.
//
// 0.9 needed a resource-fetcher adapter registered here (`initExecutorch` +
// react-native-executorch-expo-resource-fetcher), or every model load failed
// with error 186. 1.0 removed the adapter layer: the package downloads through
// react-native-blob-util itself, and the Expo fetcher package (which imports the
// removed `react-native-executorch/legacy` entry) no longer applies.
//
// What is left to do before the first render is the privacy opt-out: 1.0 sends
// anonymous download analytics to Software Mansion by default. The capture and
// tutor features also opt out through packages/app's `loadExecutorch()`; doing it
// here as well covers anything that reaches the package's hooks directly.
//
// The require is guarded because 1.0 throws while its entry evaluates when the
// native module is not linked, which is the case on visionOS
// (react-native.config.js); a top-level import would crash the app at boot.
//
// SOT: node_modules/react-native-executorch/src/fetcher/telemetry.ts
// SOT-KEYWORDS: executorch bootstrap telemetry opt-out visionos guarded require
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- guarded on purpose, see above.
  (require('react-native-executorch') as typeof import('react-native-executorch')).setTelemetryEnabled(false);
} catch {
  // No native ExecuTorch in this build: the features report "unsupported".
}

export {};
