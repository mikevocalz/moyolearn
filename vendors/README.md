# vendors/

Tarballs that cannot come from a registry. Committed on purpose — the `file:`
protocol pins a path, so CI and every collaborator must resolve the same
artefact (redraw.dev/docs/installation).

## `@reactvision/react-viro` 3.5.0-moyo.1 (the tutor room)

`reactvision-react-viro-3.5.0-moyo.1.tgz` is the `viro-native` artifact of
[mikevocalz/viro run 50928347048](https://github.com/mikevocalz/viro/actions/runs/50928347048):
viro `58b311c8` with renderer binaries from virocore `c2d44e1a`, for Android, iOS
and visionOS. `main` at `2bea318` has the same files. Take a new one from the
[paired build](https://github.com/mikevocalz/viro/actions/workflows/pico-paired-package.yml),
not from a source checkout: the AARs committed there are older than the sources.

sha256 `5be4510774f7dba4fdf4e4116844e9206b71bd5a02455c6d43b7548bf74bbba6`

It replaces 3.0.1-moyo.1, its patch, and the separately pinned
`viro-renderer-1471b3faf.aar`. 3.5 has the patch's spatial stylus and visionOS
work and the pinned renderer's depth, sharpness, passthrough, colour and
controller fixes. It does not have two things from that renderer: the optional
Logitech stylus observer (`0ea78070`) and the separate hand rays prototype
(`1471b3fa`). 3.5 has its own hand input through `XR_EXT_hand_interaction`.

The privacy scan below was made on 3.0.0-moyo.3 and has not been repeated.

**It ships no `PrivacyInfo.xcprivacy`, and it does not need to — we declare its
required-reason APIs in the app's own manifest.** Measured on the tarball's two
binaries (2026-09-13, `nm -u` plus a selector scan of `__objc_methname`):

| Binary | Required-reason symbols | Category → reason |
|---|---|---|
| `ios/dist/ViroRenderer/ViroKit.framework/ViroKit` | `stat`, `fstat` | `FileTimestamp` → `C617.1` (app-container assets: shaders, textures, `.mlmodelc`) |
| same | `mach_absolute_time` | `SystemBootTime` → `35F9.1` (frame clock) |
| `ios/dist/lib/libViroReact.a` | none | — |

No `statfs`/`statvfs`/volume-capacity key (so no `DiskSpace`), no
`NSUserDefaults`/`CFPreferences` (no `UserDefaults`), no `activeInputModes` (no
`ActiveKeyboards`). Both categories it does need were already declared for
Sentry and `expo-file-system`, so the fork added no new category — but the
attribution is written out in `app.config.ts` so the next person can tell which
reason survives if a dependency is dropped.

Two things to re-measure if the tarball is ever recut:

- Run the same `nm -u` scan. A renderer that gains a disk-space check or a
  `NSUserDefaults` write needs a new entry, and nothing catches that for you.
- **ARCore and Firebase are weak-linked and currently absent.** `ViroKit.podspec`
  documents opt-in pods (`ARCore/CloudAnchors`, `ARCore/Geospatial`,
  `ARCore/Semantics`) that pull Firebase in behind them. Our Podfile adds none of
  them, which matters: several Firebase and GoogleUtilities pods are on Apple's
  list of SDKs that must ship a signed privacy manifest (ITMS-91061). Adding a
  Cloud Anchors feature is therefore a privacy-manifest decision as well as a
  product one.

## `@quickdrawjs/*` 0.4.0-native.4 (the board)

`npm pack` of [mikevocalz/quickdraw `99165a1`](https://github.com/mikevocalz/quickdraw/tree/99165a1ccc422cb7d363f91430ae9bd94d8b20d4),
branch `fix/pen-eraser-and-version`, which sits on
[QuickDraw PR #1](https://github.com/mikevocalz/quickdraw/pull/1). Not on npm:
that scope is upstream's, and its 0.3.0 lacks the native package and the hooks
it needs. All four come from one commit, because the web page inside
`@quickdrawjs/react-native` is generated from `@quickdrawjs/core`.

| File | sha256 |
|---|---|
| `quickdrawjs-core-0.4.0-native.4.tgz` | `78d876f1f8f3f87d85c38a31537cb7711fbf7050cdc04116d8172d18baa76d05` |
| `quickdrawjs-react-0.4.0-native.4.tgz` | `f36fe933164f09a56da05b1bc905bb25689a3c74f8fb5bb65a15569c60a7fdeb` |
| `quickdrawjs-react-native-0.4.0-native.4.tgz` | `750f0eae1d22cea3a3711d3834dc730a44cda536782aac079ee51439579ca662` |
| `quickdrawjs-react-native-native-0.4.0-native.4.tgz` | `afce2f12803b679b295bc059343251bc537f2b68a10b2f270807f1503e5e69c5` |

To update: raise the version in the fork, `npm pack` each workspace, then change
the root overrides and the catalog together.

## Redraw (the animated splash)

`redraw` and `react-native-redraw` are a technical preview distributed as
`.tgz` files through GitHub Releases to wcandillon.dev subscribers. There is no
public npm package — `react-native-redraw@0.0.1` on the registry is a name
placeholder whose tarball contains a `package.json` and nothing else, and
installing it gets you no library.

Everything the splash needs is already wired:

- `react-native-webgpu` 0.9.0 — the peer dependency (≥ 0.5.11), registered as a
  config plugin in `apps/mobile/app.config.ts` with the API 26 floor Dawn needs
- `unplugin-typegpu` + the `unplugin-typegpu/babel` plugin in
  `apps/mobile/babel.config.js` — without it the `"use gpu"` stroke body ships
  as plain JS and the ink head draws nothing
- the scene itself, authored against Redraw, at
  `apps/mobile/components/splash/redraw/`

TO FINISH IT, drop both tarballs here and run one command:

```
cp ~/Downloads/redraw-<ver>.tgz ~/Downloads/react-native-redraw-<ver>.tgz vendors/
pnpm add -w "redraw@file:./vendors/redraw-<ver>.tgz" \
             "react-native-redraw@file:./vendors/react-native-redraw-<ver>.tgz"
```

Then swap the one import in `apps/mobile/components/splash/MoyoSplash.tsx`
(marked `REDRAW HAND-OFF`) and rebuild — the native side is already in the
binary, so it is a JS-only change from there.

## `@viro-external/*` at viro-external `e8244ea`

`pnpm pack` output of mikevocalz/viro-external `main` at
`e8244eaa253f303e0f283b0c82edabfeefbd848c`. `native-panels` and
`spatial-panels` stay at `4dc2775`: the current native-panels needs a newer
Nitro 1.0 nightly than this app runs.

| Tarball | sha256 |
| --- | --- |
| `viro-external-core-0.3.0-e8244ea.tgz` | `e365d39d0413e1ac27671b9bda333d18986573a20859842dadcf0501cddbbcba` |
| `viro-external-media-0.3.0-e8244ea.tgz` | `d0f4686eaeb1d5ddc17acee39cfc7322d0fa2097b5f7b5306a60d83a88559202` |
| `viro-external-meta-layout-0.2.0-e8244ea.tgz` | `5d6399674cccaef9f40a4f1125ed23af1616bc0d9fc96ae2fac1d9b6bdf78bf9` |
| `viro-external-ui-0.3.0-e8244ea.tgz` | `69b7175c5c29322475f081924d2862f8f2e833029314e5c4da938e1fefc48930` |
| `viro-external-xr-contract-0.3.1-e8244ea.tgz` | `b23c10bf800e6f53aef88bd90e9e76d143b9593c462ebb104bb097e8b585a317` |
| `viro-external-native-panels-0.1.0-4dc2775.tgz` | `d8d6248a573597dce32b8797987c5e353336535db0cb825ffe0e3185ca0845a9` |
| `viro-external-spatial-panels-0.1.0-4dc2775.tgz` | `3e1d3a7d3a69d86ab1acd24148e92ed165f62f8b05b986be4892a657cb2a30c6` |

Two of them are not live yet:

- **native-panels** is a dependency of `@acme/app` for its JavaScript, but
  its Android library is excluded from autolinking unless `MOYO_NATIVE_PANELS=1`
  (`apps/mobile/react-native.config.js` says why: it has not been built
  against viro 3.5 yet).
- **spatial-panels** is vendored and overridden but nothing depends on it.
  It is an Expo module, and Expo autolinking would compile its Kotlin, which
  has not been built against viro 3.5 yet.

## Nitro V1 ports (`*-nitro-v1*.tgz`)

The app runs Nitro Modules 1.0 alpha (`react-native-nitro-modules`,
`nitro-core` and `nitrogen` at `1.0.0-alpha.nightly.100.g107f6fc66597`, set in
the `pnpm-workspace.yaml` catalog). No Nitro library on npm targets V1 yet, so
each one below is our port, packed from the `nitro-v1` branch of a private
repo (`~/nitro-v1-ports/<repo>` locally). `pnpm.overrides` in the root `package.json` points
each package name at its tarball. Every tarball is newer than the commit it was
packed from.

| Tarball | Port (`nitro-v1` branch) and commit | sha256 |
| --- | --- | --- |
| `react-native-mmkv-4.3.2-nitro-v1.tgz` | [mikevocalz/react-native-mmkv-nitro-v1](https://github.com/mikevocalz/react-native-mmkv-nitro-v1/tree/nitro-v1) `ecb01694709e9305cc53c9b882bb9f9474fe77b8` | `b060b7531aa1cfc901da6408de38de232e161d1eeb0e1c32454fe2ba0cc70735` |
| `react-native-nitro-fetch-1.6.2-nitro-v1.tgz` | [mikevocalz/react-native-nitro-fetch-nitro-v1](https://github.com/mikevocalz/react-native-nitro-fetch-nitro-v1/tree/nitro-v1) `5341e3fb29045a8a39150171e19733f5d2f9c142` | `7234e18c49360c43f9d11e7f730f108eae97a40737c6afe69c51bf692d307d70` |
| `react-native-nitro-image-0.15.2-nitro-v1.tgz` | [mikevocalz/react-native-nitro-image-nitro-v1](https://github.com/mikevocalz/react-native-nitro-image-nitro-v1/tree/nitro-v1) `f0e028dc6c5ea2efc28461fed86d3c5aab747ad8` | `1a10d308cd955a37e34e5841972973933ba1bf2709eb88e71253eca1f8f57a65` |
| `nitro-canvas-in-Vision-0.0.2-rive.4-nitro-v1.tgz` | [mikevocalz/nitro-canvas-in-Vision-nitro-v1](https://github.com/mikevocalz/nitro-canvas-in-Vision-nitro-v1/tree/nitro-v1) `f3393b6331caafa0f6a1113dbedda85369f47598` | `63ec01adc7cee19b3f6cd15fb7b6154d45970d1757cd8300087b5b5d08f8db9e` |
| `expo-pico-core-1.0.0-nitro-v1.tgz` | [mikevocalz/expo-pico](https://github.com/mikevocalz/expo-pico/tree/nitro-v1) `13b799e230eaba5ec1812e8b301ac0ce0f9e10cc` | `eab4590b762533e2f31f59ba61a9a61077b4747ff851cd2f3132a22387bddebd` |
| `react-native-vision-camera-5.2.3-nitro-v1.tgz` | [mikevocalz/react-native-vision-camera-nitro-v1](https://github.com/mikevocalz/react-native-vision-camera-nitro-v1/tree/nitro-v1) `19f6845ba90bbd9f3723394c66215f0ff5b5787d` | `33320156b896358ecc2798e546dd425f4df48ef550ce4bf4bab26588cdf9f146` |

Three patches were deleted with this move because their changes are inside the
ports: `react-native-nitro-image.patch` and `react-native-vision-camera.patch`
(the `com/facebook/react/viewmanagers` source exclusion and `compileOnly`
react-android) and `nitro-canvas-in-Vision.patch` (the C++ is byte-identical in
the port and the Swift edits are carried over).

`react-native-nitro-image` is declared directly by `@acme/app` at
`0.15.2-nitro-v1.0`. Without that, pnpm resolved vision-camera's dependency on
it from the registry (stock 0.15.2, Nitro 0.37) and the override never applied.
`@acme/secure` and `@acme/ui` declare `react-native-nitro-modules` and
`nitro-core` because they import `react-native-mmkv`; with the runtime
undeclared, pnpm kept a stale 0.37.1 for mmkv's optional peer in those two
workspaces.

The nitro-image tarball was not re-run through `npm pack`. It is the
`8bdac27` tarball with one member replaced, `apple/ThumbHash/ThumbHash.swift`,
which `f0e028d` changes from `#if os(iOS)` to
`#if os(iOS) || os(tvOS) || os(visionOS)` so `thumbHashToImage` exists on
visionOS (`HybridImageFactory.swift` calls it). The other 260 entries are
byte-identical to the `8bdac27` tarball, headers included. `pnpm-lock.yaml`
records the tarball's sha512 integrity, so regenerate the lockfile after any
recut.

All ports peer `react-native >=0.88.0`, which 0.88.0-rc.2 does not satisfy
under semver. pnpm warns and installs; nothing enforces it.

To recut one: commit and push on the port's `nitro-v1` branch, `npm pack` from
the package directory, copy the tarball here, update the override and this
table.

## `kinetrell` 0.1.0-alpha.2 (the motion runtime behind `@acme/motion`)

Packed from [mikevocalz/Kinetrell](https://github.com/mikevocalz/Kinetrell) tag
`0.1.0-alpha.2` (commit `00d0ed4c8d825445686547b7760aa7664b0caefb`): the tag's
source, built with its own `tsdown` (`prepare`) under Node 24.22.2, then
`npm pack --ignore-scripts`. `package.json` is byte-identical to the tag's.
No Moyo patches. Why a tarball and not the git tag:
[ADR-124](../docs/decisions/adr-124-kinetrell-by-git-tag.md).

| Tarball | sha256 | npm integrity |
| --- | --- | --- |
| `kinetrell-0.1.0-alpha.2.tgz` | `799a7df7b2e2f83c2fd5ea7d4252417a32d7c46b2a58382490eb80fa3ce6517a` | `sha512-f/l+xcD/VUOHU…wlxPyY0gC3fnw==` (full value in `pnpm-lock.yaml`) |
