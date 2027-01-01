# Business Studio: latest npm admission

Requested October 11, 2026. Base: PR #92. This change adds a live npm resolver, a fail-closed freshness check, contract tests, and a narrowly scoped draft-branch refresh workflow. It does not assert that the starting catalog is already current.

## Version policy

Resolve `https://registry.npmjs.org/<package>/latest`; validate the package name, stable exact semver, absence of deprecation, registry tarball origin, and canonical 64-byte SHA-512 integrity. Pin that exact version in the existing default pnpm catalog and regenerate `pnpm-lock.yaml`. Do not put the mutable string `latest` into package manifests. No nightly/canary substitutions, silent downgrade, guessed version or search-result-only verification. Registry failure is a blocker, never a successful empty report.

Scope: Gesture Handler, Reanimated, Worklets, Skia, React Native WebGPU, TypeGPU and the existing Graphite platform binary packages. The deprecated `react-native-wgpu` alias must not be introduced. Every installed target must use the default catalog in all workspace dependency manifests; direct pins, named catalogs, or overrides that bypass the catalog fail the freshness gate. Root overrides may reference the exact default catalog to keep optional peers on one audited version. The resolved lockfile is checked for older duplicate copies too. Packages absent from both manifests and the catalog are recorded as candidates only, not installed speculatively. Existing mobile WebGPU and TypeGPU dependencies are catalog-managed targets, not candidates. PhotoCraft and Mailcheap are source repositories, not invented npm packages. Preserve their reviewed commit pins and licensing checks.

Existing Expo/React Native preview SDK pins and unrelated packages are not globally upgraded or downgraded by this feature. Latest npm admission is necessary but not sufficient for SDK, native patch, Graphite or ABI compatibility. A conflicting latest release blocks this draft until its migration passes; do not fall back to an old release.

## Commands

- `node --test tooling/business-studio-npm.test.mjs` tests the resolver without network calls or package installation.
- `node tooling/business-studio-npm.mjs --check` queries npm and fails on stale installed catalog targets, older resolved copies, or committed receipt evidence that differs from the registry/catalog.
- `node tooling/business-studio-npm.mjs --write` writes exact catalog pins and a versioned evidence receipt. It does not install anything.
- `corepack pnpm install --lockfile-only --ignore-scripts --no-frozen-lockfile` regenerates resolution. Then a real cold-cache install, patches, typecheck, lint, web builds and device builds are mandatory.

The workflow may commit only to the same-repository `chore/business-studio-latest-npm` draft branch, never main or another PR, with no force push. It uses the built-in GitHub token and never reads application/provider secrets. Concurrent branch changes reject the push. It commits only catalog, pnpm lock and npm receipt after successful resolution and a fresh `--check` of that regenerated candidate, before any commit or push. The post-push check remains a second registry observation. All referenced Actions are pinned to verified official commit SHAs; checkout retains the current v4 security backports and credential persistence stays disabled. Standard CI must be rerun on the resulting head: GitHub-token commits do not themselves trigger a new workflow run. A lock-only resolution is not a native compilation or peer-compatibility proof.

## Merge gates

- Registry receipt and pnpm lock correspond to the actual draft head; no untracked version exceptions.
- Existing Reanimated/Gesture Handler/Worklets patches apply to the selected versions.
- Frozen install plus all framework checks; browser keyboard/touch tests; iPad and Android native builds/device checks.
- Skia/Graphite binary versions and JS WebGPU owner compatibility proven before enabling the PhotoCraft renderer.
- Re-run freshness immediately before merge; do not merge on this draft's initial fixture tests alone.

Current validation uses the repository Node 24.19.0 runtime, dependency-free resolver and manifest-coverage contracts, and a direct npm registry receipt. Catalog and lockfile refreshes include existing mobile WebGPU and TypeGPU dependencies and Graphite platform binaries. Worklets is forced through its existing catalog because Expo optional-peer resolution otherwise installs 0.10.x alongside Reanimated 4.7.x, which requires 0.13.x. Full current-head CI and native builds remain mandatory.

Engineering ownership: dependency/native compatibility, UI/accessibility, Rust/FFI, GPU, security and QA. Use repository CONTRIBUTING, the React best-practices skill and Software Mansion's current migration guidance. Required project references remain expo/skills, mattpocock/skills, Argent/agent-device, coreyhaines31/marketingskills, pbakaus/impeccable and petergyang/no-ai-slop. Device-tool or skill naming is not evidence of a successful test.


## Shared Dawn admission for Graphite 154.3

WebGPU 0.13.1 moves Dawn binaries and headers into `react-native-webgpu-dawn@154.3.0`. The old postinstall copied from WebGPU's removed `libs/android` layout and stamped `dawn-chrome-m154`, which the native single-Dawn guard correctly rejected against `chrome-m154a`.

`tooling/enable-skia-graphite.mjs` now verifies the exact renderer/WebGPU/Graphite/Dawn package identities and source metadata before staging anything. It copies the shared owner's actual four Android ABI libraries and generated Dawn headers, normalizes header locations like upstream, and invalidates old platform copy caches. An admission stamp is written only after successful staging; warm installs refresh owner files rather than trusting destination existence. The existing native single-Dawn guard is unchanged.

Private Graphite headers come from the SHA-256-pinned [upstream header release](https://github.com/wcandillon/react-native-skia/releases/tag/skia-graphite-m154_8037_58a). Its Skia submodule commit matches the 154.3 publisher. The [renderer-to-binary Skia comparison](https://github.com/google/skia/compare/9f9e6beb751091ef69163d2b4fdcd1e711b594ac...2466dcf3937437e217e7f284afe0e1aae15891ce) contains a Ganesh-internal change, not a changed Graphite/public header interface. Exact admission values and checksum are in the installer, not inferred from a milestone string.

`node --test tooling/enable-skia-graphite.test.mjs` covers unknown combinations, mismatched header source/patches, missing ABIs, absent optional upstream header-shim directories, cold/warm cache invalidation and checksum/download failures without network calls. Separate cold and warm staging checks used integrity-verified npm artifacts and the checksum-verified real header archive; all copied Dawn libraries matched their owner bytes. Neither check proves native compile/link success. CocoaPods lock regeneration is complete for the checked-in native dependency and Podfile inputs. The artifact-producing commits, stable lock/output digests and subsequent tooling changes are distinguished in `native-lock-provenance.json`. The installer directory safeguard, Android diagnostics and opt-in CI scheduling do not change CocoaPods declarations or admitted package versions. Terminal native builds of the final published head remain required.


## Shared Dawn admission for Graphite 157.1

`react-native-webgpu@0.21.0` depends on `react-native-webgpu-dawn@157.1.0` and still declares Dawn `chrome-m157`, so the Gradle and podspec single-Dawn guards compare the same tag as before. The 157.1.0 Dawn is the same source commit (`ada56770…`) with one added `metal-suspend-submissions-in-background.patch`, and its Skia label becomes `m157a`; the Graphite binaries carry the same label. The installer admits that exact patch list and label and rejects the 157.0.0 metadata.

Both Graphite/Dawn packages were published from react-native-skia `00a480f3`, whose `externals/skia` submodule is still `b94213a1`, the pin used for 157.0.0. The three private headers were downloaded again from that commit on 2026-11-04 and hash to the existing SHA-256 pins. A real install then staged them, and all four Android `libwebgpu_dawn.so` copies matched the owner package byte for byte.

WebGPU 0.19.2 → 0.21.0 leaves the public surface the app uses unchanged: `Canvas`, `GPUDeviceProvider`, `useMainDevice` and the `CanvasRef`/`NativeCanvas`/`RNCanvasContext` types are the same in the declarations. The rest of the change is internal: codegen types now come from `react-native`'s `CodegenTypes`, there is a Dawn blob (pipeline) cache, background submissions are suspended on Metal, and device-loss and error events reach worklet runtimes on their next awaited operation. The Android Gradle file now honours a root `ndkPath`/`ndkVersion`. No app code changes. Terminal native builds of the published head remain required.

WebGPU 0.21.0 → 0.21.1 (published 2026-11-04) changes two files in the tarball. `package.json` drops dev-only tooling, and the dependency on `react-native-webgpu-dawn@157.1.0` is unchanged. The podspec's `s.platforms` adds tvOS and removes visionOS, because Dawn ships no `xros` slice. This app already keeps the pod off visionOS (`apps/mobile/react-native.config.js`, with `hearts-gpu.visionos.tsx` as the stub), so the visionOS build input does not change. No tracked `Podfile.lock` lists the pod. No JS, C++ or Gradle source changed.


## Shared Dawn admission for Graphite 158.1 and WebGPU 0.25

`react-native-skia-graphite-{android,apple-ios,apple-macos}@158.1.0` and `react-native-webgpu-dawn@158.1.0` were published from react-native-skia `3d092273`. Dawn is the same source commit as 158.0.0 (`1716e88c…`). Its patch list replaces `metal-maccatalyst.patch` with `metal-platforms.patch`, and the Skia label becomes `m158a`. The installer admits that exact list and label and rejects the 158.0.0 metadata.

WebGPU 0.24.0 stopped depending on `react-native-webgpu-dawn`. Gradle and the podspec now download the `binaries-158.1.0` release archives themselves, pinned by SHA-256 in the package's `binaries.json`. Graphite still takes its Dawn from the npm package, so `apps/mobile` declares `react-native-webgpu-dawn` directly through the catalog. The installer compares WebGPU's `binaries.json` (version, Skia label, Dawn commit and patches) with the shared owner instead of the removed dependency field, so one Dawn is still the only admitted combination. `node --test tooling/enable-skia-graphite.test.mjs` adds a case for a `binaries.json` naming another release or patch list.

`externals/skia` at `3d092273` is `75584a96`, the same commit the 158.0.0 publisher used. The three private headers were downloaded again from it on 2026-11-25 and hash to the existing SHA-256 pins.

Between 0.21.4 and 0.25.0 the global `RNWebGPU` object renames its video-frame API (`NativeVideoFrame` becomes `NativeBuffer`, `createVideoPlayer` becomes `createTestVideoPlayer`), drops `createNativeBufferTexture`/`createNativeBufferExternalTexture`, and adds native-buffer presentation, `requestAnimationFrame` and `purgeGpuResources()`. Nothing in `apps/` or `packages/` calls the global or names those types. The app imports `Canvas`, `CanvasRef`, `NativeCanvas` and the device-provider hooks, which are unchanged, and the workspace typecheck passes against 0.25.0. WebGPU 0.24.0 → 0.25.0 (published 2026-11-25) keeps `binaries.json` byte-for-byte, and Android drops `WebGPUHardwareBufferView.java`, which nothing here references. WebGPU 0.25.0 → 0.26.0 (published the same day) also keeps `binaries.json` byte-for-byte (Dawn `1716e88c`, binaries 158.1.0). It adds an optional `options` argument to `createNativeBufferFromPointer()`, which nothing here calls, and renames the Apple binary-cache stamp files from `.signature` to `.stamp` so App Store Connect stops rejecting archives (ITMS-91063). No app code changes. Terminal native builds of the published head remain required.

WebGPU 0.29.0 → 0.30.0 (published 2026-12-21) keeps `binaries.json` byte-for-byte (Dawn `1716e88c`, binaries 158.1.0, same patch list) and the podspec unchanged, so the Graphite admission only moves `ADMISSION.webgpu`. The change is additive: a new `CanvasStats` type and `getStats()` on the canvas context (backed by `RNWebGPU.getCanvasStats` and `cpp/rnwgpu/CanvasStats.h`). Nothing in `apps/` or `packages/` needs it. No app code changes. Terminal native builds of the published head remain required.

Workflow pin provenance (verified 2026-10-11): [checkout v4 security backport](https://github.com/actions/checkout/commit/11d5960a326750d5838078e36cf38b85af677262), [setup-node v4.4.0](https://github.com/actions/setup-node/releases/tag/v4.4.0), and [upload-artifact v4.6.2](https://github.com/actions/upload-artifact/releases/tag/v4.6.2). Regression coverage rejects mutable refs and proves a failing candidate check prevents the publication shell from invoking authentication, commit or push.


## Regenerated CocoaPods locks and native verification

Both tracked CocoaPods locks are copied unchanged from SHA-256-verified native workflow artifacts. The iOS lock comes from the successful #93 build and is byte-identical to #94's independently generated lock. The visionOS lock comes from #94's successful simulator test-build; its native configuration and 1,450-package mobile runtime closure match #93. Exact run/artifact IDs, digests, Podfile checksums and versions are recorded in `native-lock-provenance.json`.

The locks retain CocoaPods 1.17.0 output, including existing precompiled-Expo dependency normalization and the visionOS Podfile's absolute Viro package paths. No generated version or checksum was edited manually. These are compile/build-for-testing results, not physical-device or executed on-device test evidence.

Android's earlier runs ended with runner shutdown/SIGTERM during native compilation. The diagnostic-only heartbeat then captured severe memory pressure immediately before shutdown: 15,729 of 15,989 MiB RAM used, only 260 MiB available, and all 3,071 MiB swap occupied, with 67 GiB disk free. Two Java processes and three large clang++ processes dominated memory. This supports a scheduling repair; it does not prove the exact host termination mechanism.

The CI-only profile serializes Gradle work with `--max-workers=1 --no-parallel` and bounds Ninja compilation/linking with one shared two-job pool through supported CMake arguments. It retains the assembly task, arm64 architecture, 6 GiB Java heap, dependency versions and success/failure gate. The heartbeat still records timestamp/memory/disk/process names and RSS every 30 seconds, preserves the wrapped exit status and forwards interruption without logging environment values or full arguments. The final-head native build must pass; resource telemetry is not a substitute for compilation. The retained real CMake 3.22.1/Ninja fixture forces a higher `-j8` scheduler limit: its uncapped compiler peak was seven, its bounded peak was two, both binaries returned the same output, and seven compile/two link edges referenced the shared pool. CI runs that fixture using the installed Android toolchain and then verifies actual generated arm64 Debug Ninja files, requiring Skia output and bounded compiler/linker edges. The host fixture does not substitute for full Gradle/mobile compilation.

The shared wildcard-export barrel-checker regression and truthful review-time canvas reference annotations are backported unchanged from #90's reviewed commit `8f69044a0b576407d70cd67369084e9c49fab671`. They repair root guards without importing the Science feature or adding a native module to a web barrel.

## Executed hosted-device checks

The native workflows also execute the existing anonymous rendering/lifecycle smoke route on an available iPad simulator and an ordinary-mobile Android emulator, retaining exact artifact/source identity, JUnit and screenshots. See [native-runtime-checks.md](./native-runtime-checks.md) for the assertions and the explicit software-GPU and simulator limitations. This adds execution after compilation without replacing the Quest build, changing admitted versions, or waiving any existing merge gate. A workflow definition or local contract test is not a successful hosted runtime result; completed final-head runs and their actual artifacts remain required.
