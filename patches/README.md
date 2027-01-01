# Patches

Patches are applied by Bun from the root `package.json` `patchedDependencies`. Bun matches each key by exact `name@version`, so a version bump must rename the key in the same change, or the patch stops applying (Bun prints `no longer applies`). `tooling/business-studio-npm.mjs` renames keys for the pins it bumps.

## `@seshuk/payload-storage-bunny@3.1.2`

**Why:** the adapter targets Payload 3 and imports `initClientUploads` from
`@payloadcms/plugin-cloud-storage/utilities`. Payload 4 removed that export —
verified absent from both `@payloadcms/plugin-cloud-storage@4.x` and `payload@4.x`
core. It is the ONLY symbol the adapter imports that no longer exists; every
other one (`cloudStoragePlugin`, `createClientUploadHandler`, `sanitizePrefix`,
`getFileKey`, `getFilePrefix`) is still there.

**What the patch does:** vendors `initClientUploads` verbatim from
`@payloadcms/plugin-cloud-storage@3.88.0` into the adapter's entry file and drops
the import. The function only mutates `config.endpoints` and
`config.admin.{dependencies,components.providers}` — all unchanged in Payload 4 —
so it runs unmodified.

**3.1.x adds a second gap:** its client-upload endpoint imports
`assertClientUploadFileSize` from `payload/internal`, which payload 3.97 exports
and the Payload 4 canaries do not (`assertClientUploadAccess`,
`assertClientUploadAllowed` and `createClientUploadReceipt` are still there). The
patch vendors that four-line size check verbatim from `payload@3.97.0`
`dist/uploads/assertClientUploadAllowed.js` into the endpoint. Every other
`payload`, `payload/internal` and `@payloadcms/*` import of the adapter was
checked against the installed canary.

**Also required, in the root `package.json`:**

```json
"overrides": {
  "@payloadcms/plugin-cloud-storage": "4.0.0-canary.20261219",
  "@payloadcms/translations": "4.0.0-canary.20261219"
}
```

Payload 4 hard-fails at `getPayload()` if any `@payloadcms/*` package disagrees
with core, and the adapter pulls the 3.x line transitively. Keep these pinned to
whatever `payload` itself is on.

**Verified end to end** against the live zone: boot, `payload.create()` with a
file, bytes present under `moyolearn/` with matching content, absent from the
zone root, and `payload.delete()` cascading to Bunny.

**Remove this when** the adapter ships a Payload 4 build. Upstream issue:
`docs/decisions/payload-storage-bunny-payload4-report.md`.

## `expo-router@57.0.15` (removed)

The patch for the `NavigationContainer` "state update on a component that
hasn't mounted yet" race applied to a stray 57.x copy that the UI kit's
`expo-router: "*"` optional peer resolved to the root. The kit (now
`packages/app/components`, so `packages/app`) lists
`expo-router` as a `catalog:` devDependency, so one 58.x copy is installed. The
race itself is gone upstream: 58.1's container reads `getInitialState()` through
a Suspense-retried promise and has no `lastUnhandledLink` state to set.

## `@reactvision/react-viro@3.0.1-moyo.1`: appcompat on the two Android shims

> **Applied in the tarball, not at install.** Bun's `patchedDependencies` only patches registry packages, and this one comes from a local `file:` tarball. The patch below is therefore baked into `vendors/reactvision-react-viro-3.0.1-moyo.1-patched.tgz` (the original archive with this file applied, same package version), which the root `overrides` points at. The `.patch` stays here as the record of what changed; regenerate the tarball from it when the base archive changes.

The `react_viro` and `viro_renderer` Gradle modules are thin wrappers around
prebuilt AARs whose resources use appcompat theme attributes (`colorPrimary`,
`dialogCornerRadius`, `buttonBarButtonStyle`). Neither module declared
appcompat, so a release build failed in `verify<Variant>Resources` with
`AAPT: error: style attribute 'attr/colorPrimary ... not found`. Debug builds
skip that task, so this did not show up until `assemblePicoRelease`. Each shim
now declares `androidx.appcompat:appcompat:1.7.0`, the version React Native
0.88 pins, so it adds no second copy to the app.

The same shims disable every `bundle*Aar` task, because AGP refuses to publish
an AAR that wraps a local `.aar`. That also caught
`bundle<Variant>LocalLintAar`, which only feeds lint, so the app's
`lintVitalAnalyze<Variant>` failed on a missing `out.aar`. The filter now
leaves `*LocalLintAar` enabled; both shims build it. The same patch also carries
the visionOS module changes and the `moyoViroRendererAar` override that were
already in it.

The Android MainApplication generator now awaits its read and write in both
the TypeScript source and compiled plugin. Its previous callback IO returned
from the dangerous mod before Expo's following MainApplication provider ran,
so a fresh prebuild could read stale package registrations and a late write
could overwrite the app's repairs. The package version stays pinned. The
single-process Expo compiler regression covers fresh and repeated generation;
remove this correction when the generator awaits its IO upstream.

## `expo-sharing@58.0.24`

**Why:** `ios/ResolveUrlContentDetails.swift` uses `URL`, `URLRequest`,
`URLSession` and `HTTPURLResponse` without `import Foundation`. It is the only
Swift file in the package without it. CocoaPods builds got Foundation through
the umbrella header; the SwiftPM app build (explicit modules) does not, and fails
with `cannot find type 'URL' in scope` (#141 iOS `simulator` run 41930144115).

**What the patch does:** adds `import Foundation` at the top of that file.
Remove it when an expo-sharing release adds the import.

## `react-native@0.88.2`

**Why:** the iOS `simulator` job failed some of the time with
`Moyo.xcodeproj: error: Missing package product 'reactnativewebgpu_ReactNativeWebGPU.ReactNativeWebGPU'`
(integration head 7a0c8479, job 139454295287; PR #158 head e982cd31). The same
code passed on d3c359bc (job 139406662172) and 02ada6e4.

`react-native-webgpu` (0.26.0 then, 0.30.0 now) registers its package through an autolinking
plugin that creates `build/generated/autolinking/libs/ReactNativeWebGPU`, a
symlink to the package. `scripts/spm/generate-spm-autolinking.js` prunes
`libs/` before it runs plugins and keeps only the aliases React Native wrote
itself, so every regeneration deleted that symlink ("Removed stale
libs/ReactNativeWebGPU") and the plugin made a new one. The scheme pre-action
"Sync SPM Autolinking" regenerates right after Xcode's "Resolve Package Graph",
so the alias Xcode had loaded was replaced mid-build. The file's own comment
names the result: recreating a package root Xcode already resolved fails with
"Missing package product". Whether Xcode noticed the swap before planning the
build decided the outcome: the failing run planned 153 targets, the passing
run 157 (the four `ReactNativeWebGPU*` targets).

**What the patch does:** runs the prune after the plugins and keeps any
`libs/<Name>` alias a plugin returns as a package path. The alias now keeps
its inode across syncs, and aliases for removed dependencies are still pruned.

**Remove it when** React Native's generator keeps plugin-owned `libs/`
aliases on its own.

## `react-native-executorch@1.0.0`

**Why:** the package ships only a podspec; the iOS app links native code through
SwiftPM (tooling/ios-spm.mjs). 1.0 rewrote the native layer (cpp/core +
cpp/extensions, prebuilt ExecutorchLib/XNNPACK/Core ML archives downloaded by its
postinstall), so the 0.9.3 manifest could not be carried over.

**What the patch does:** adds a `Package.swift` written from the 1.0 podspec for
the configuration the root `package.json` selects (OpenCV on, Phonemis off,
XNNPACK + Core ML on, MLX off), a `react-native-spm-prefix.h`, an empty
`spm/public` header directory, and `swiftpmConfig.name = "rnexecutorch"`. The
backend archives are force-loaded per SDK from `third-party/ios/spm-libs/<sdk>/`,
which tooling/ios-spm.mjs fills; opencv2 is the repackaged `opencv-rne` 4.11.0 as
before. Not yet proven by a macOS build.

**Remove it when** react-native-executorch ships a Package.swift.

## `eslint-plugin-react@7.37.5`

**Why:** ESLint 10 removed `context.getFilename()` and `context.getSourceCode()`.
7.37.5 (npm latest) still calls them in `util/version.js`,
`rules/jsx-filename-extension.js` and `rules/forward-ref-uses-ref.js`, and every
lint run died with `contextOrFilename.getFilename is not a function`.

**What the patch does:** reads `context.filename` / `context.sourceCode` first and
falls back to the old methods, which is how the plugin's own `util/eslint.js`
already handles the rest.

**Remove it when** eslint-plugin-react supports ESLint 10.

## `@sentry/react-native@8.40.2`

**Why:** Xcode 27.1 embeds a static framework binary target by stripping it and
injecting a stub binary, and that step runs `lipo -create` with no inputs.

**What the patch does:** points the manifest at `Sentry-Dynamic.xcframework.zip`
for sentry-cocoa 9.37.1. The checksum is the SHA-256 of that release asset (the
same download reproduces the published checksum of the static archive).

## `react-native-screens@4.31.0`

4.31 ships its own Package.swift, so the hand-made manifest and `spm/include`
shims were dropped. What remains: `#import <UIKit/UIKit.h>` in
`ios/bridging/RNSReactBaseView.h`, and visionOS fallbacks in
`ios/conversion/RNSConversions-SplitView.mm` for the split-view behaviours and
display modes the visionOS SDK does not have.

## Dropped with this round of upgrades

`react-native-svg` 15.16.2, `react-native-keyboard-controller` 1.25.1,
`react-native-enriched-html` 1.3.0 and `react-native-audio-api` 1.0.2 now ship
their own Package.swift; their patches only added a scaffolded manifest (and,
for keyboard-controller, made the old-architecture view manager public, a file
upstream's manifest now excludes). See docs/dependency-catalog.md.

