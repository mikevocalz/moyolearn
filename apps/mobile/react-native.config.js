// Native autolinking policy for targets whose SDK support differs from iOS.
// The published ExecuTorch and Dawn (react-native-webgpu) XCFrameworks have no
// xros slices; keeping them linked makes CocoaPods select framework directories
// that do not exist, and the Moyo link step fails with
// `ld: library 'webgpu_dawn' not found`. iOS and Android retain the production
// on-device OCR, tutor and WebGPU implementations.
// SOT-KEYWORDS: react native autolinking visionos executorch xros native dependency
const visionOS = process.env.MOYO_VISIONOS_BUILD === '1';

// `@viro-external/native-panels` (the native QuickDraw board and the native
// Rive panel behind the Round 2 device-validation switches) is JS-only unless
// a build sets MOYO_NATIVE_PANELS=1. Viro is no longer the blocker: 3.5.0-moyo.1
// has the `CanvasSurfaces` class its Kotlin imports. What is left is a build and
// a headset pass with it linked. Unlinked, the switches stay inert:
// `nativePanelsLinked` reports false.
const nativePanels = process.env.MOYO_NATIVE_PANELS === '1';

module.exports = {
  dependencies: {
    'react-native-executorch': visionOS ? { platforms: { ios: null } } : {},
    'react-native-keyboard-controller': visionOS ? { platforms: { ios: null } } : {},
    'react-native-pulsar': visionOS ? { platforms: { ios: null } } : {},
    'react-native-webgpu': visionOS ? { platforms: { ios: null } } : {},
    // apps/mobile lists these so the iOS SwiftPM build links them (see
    // tooling/ios-spm.mjs). visionOS linked none of them before that and does
    // not now. VisionCamera's AVCaptureVideoPreviewLayer and focus/exposure modes
    // and Skia's UIScreen are unavailable in the visionOS SDK; the other three
    // have never been built for it.
    'react-native-vision-camera': visionOS ? { platforms: { ios: null } } : {},
    '@shopify/react-native-skia': visionOS ? { platforms: { ios: null } } : {},
    'react-native-audio-api': visionOS ? { platforms: { ios: null } } : {},
    'react-native-enriched-html': visionOS ? { platforms: { ios: null } } : {},
    '@react-native-masked-view/masked-view': visionOS ? { platforms: { ios: null } } : {},
    // Forge uses generated Nitro v1 bindings matched to this host. Its Android
    // XR backend requires CanvasSurfaces in Viro; keep the learner fallback
    // until that backend is deliberately built and validated.
    '@nitro-forge/board': process.env.MOYO_FORGE_BOARD === '1' ? {} : { platforms: { android: null, ios: null } },
    '@viro-external/native-panels': nativePanels ? {} : { platforms: { android: null, ios: null } },
  },
};
