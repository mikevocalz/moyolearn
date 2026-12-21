# Dependency catalog notes

The version catalog moved from `pnpm-workspace.yaml` to the root `package.json` (`workspaces.catalog`) when the monorepo switched to Bun. JSON cannot carry comments, so the reasoning that sat beside each pin lives here. Keep it next to the pin's name when you change a version.

Overrides live in the root `package.json` `overrides`; patches in `patchedDependencies` (Bun keys them by exact version, so a version bump must rename the key, or the patch silently stops applying).

## `apps/desktop` (excluded from the workspace)

apps/desktop is a Legend Spark app on Expo SDK 55 / RN 0.83 with its own npm
lockfile; re-include it when Spark ships on Expo SDK 58 or later (ADR desktop/0001).

## Overrides

Overrides live in the root `package.json` `overrides`. JSON cannot carry a
comment, so the reasoning stays here:

  lightningcss 1.30.1 — uniwind and @expo/metro-config both drive it, and
    1.31 changed the serde structs ("expected an object-like struct named
    Specifier"). uniwind (1.14.1, npm latest) still pins 1.30.1 exactly; this
    holds metro-config to the same copy.
  react / react-dom 19.3.1 — ALSO in `catalog:`. An override outranks the
    catalog silently, so a bump in one place without the other gives a
    workspace whose declared version is not its installed one. Bump both.
  react-native 0.88.2 — same rule, and the line Expo SDK 58 requires
    (`expo/bundledNativeModules.json`); 0.89 belongs to SDK 59.
  @expo/dom-webview 58.0.2 — expo declares it an optional peer at "*", so a
    stale copy kept satisfying it while @expo/log-box wants ^58.
  expo-asset 58.0.21 / expo-file-system 58.0.18 / expo-modules-core 58.2.3 —
    the versions expo 58.1.4 depends on. Open peer ranges elsewhere (an
    `expo-asset >=12` peer once pulled an SDK canary that imported a module the
    runtime lacked) would otherwise resolve a second native-module JS copy.
  @payloadcms/plugin-cloud-storage / @payloadcms/translations — pinned to the
    `payload` version. Payload 4 hard-fails at `getPayload()` when any
    `@payloadcms/*` package disagrees with core, and the Bunny adapter pulls
    the 3.x line transitively.
  sharp → `catalog:` — `@payloadcms/transformer-sharp` depends on sharp at an
    exact patch; the override keeps one libvips in the process.
  react-native-worklets → `catalog:` — one worklets runtime; reanimated and
    react-native-executorch (peer `<0.14`, see below) would otherwise disagree.
  file:./vendors/*.tgz — vendored ports; see patches/README.md.

## `catalog`

One version per dependency, declared once. Every package.json uses `catalog:`.

Expo SDK: npm `latest` for `expo` is the SDK 58 line (58.1.4; SDK 59 is only on
`next`), so every `expo-*` / `@expo/*` package takes its newest 58.x, and the
native modules Expo bundles (react-native, reanimated, worklets, gesture
handler, screens, safe-area, svg, webview, keyboard-controller, Skia) take the
newest release that still fits `expo/bundledNativeModules.json` — react-native
stays on 0.88.x. Where the repo already ran ahead of Expo's line (reanimated
4.8, worklets 0.14, gesture-handler 3.5, keyboard-controller) it takes the
latest patch of that line.

## `@anthropic-ai/sdk`

runtime core (Expo SDK 58 — RN 0.88.0)

## `react-native-audio-api`

1.0.2. The 0.13 SwiftPM manifest in patches/ is gone: 1.0 ships its own
Package.swift, which resolves FFmpeg and the Ogg/Opus/Vorbis libraries as
checksummed binary targets (rn-audio-libs v4.0.0) instead of the podspec's
download step, so tooling/ios-spm.mjs no longer runs the download script.
FFmpeg became opt-in in 1.0; apps/mobile/package.json sets
`"react-native-audio-api": { "enableFFmpeg": true }` (read by both the
Package.swift and android/build.gradle) to keep 0.13's behaviour. JS changes:
`onEnded` is now `onended`, and `AudioRecorder.connect(context, node)` replaces
`context.createRecorderAdapter()`.

The same move to upstream manifests applies to `react-native-svg` 15.16.2,
`react-native-keyboard-controller` 1.25.1 (Expo SDK 58 itself expects 1.22.7)
and `react-native-enriched-html` 1.3.0: each now ships a Package.swift that
defines what our patch used to (RCT_NEW_ARCH_ENABLED, header paths, the
codegen output), so their patches were dropped. Proving these four in an iOS
SwiftPM build needs macOS CI.

## `react-native-nitro-modules`

Nitro V1 alpha. These three move together: generated bindings must match
the runtime exactly, or Nitro fails at startup with "Nitro was installed
twice". There is no `alpha` dist tag on npm despite the docs; this is the
`alpha-nightly` build every vendored port in vendors/ was generated with.

## `@react-native-masked-view/masked-view`

expo-router imports it; listed so the iOS SwiftPM build links it (see tooling/ios-spm.mjs).

## `react-native-webgpu-dawn`

WebGPU 0.24 downloads Dawn from the react-native-skia `binaries-158.1.0`
release itself and no longer depends on this package. Graphite still takes
its Dawn from here (tooling/enable-skia-graphite.mjs), so the shared owner
is declared directly; same source commit and patch list as binaries.json.
react-native-webgpu 0.30.0 still pins the same `binaries-158.1.0` Dawn
(chrome-m158), so the Skia 2.14.0 / Graphite 158.1.0 / Dawn 158.1.0 set is
unchanged; only `ADMISSION.webgpu` in tooling/enable-skia-graphite.mjs moved.

## `react-freeze`

Declared explicitly even though react-native-screens already pulls it in:
`TutorPresence` imports `Freeze` directly, and a hoisted transitive is a
phantom dependency that disappears the day screens changes its own tree.
The version is the one screens resolves, so nothing new is installed.

## `react-native-executorch`

1.0.0, a rewrite. `OCRModule`/`SpeechToTextModule`/`LLMModule` and the
`*_ENGLISH`/`WHISPER_TINY`/`QWEN3_*` constants are gone; the app now uses
`createPaddleOcr` (PP-OCRv6, decoded RGBA pixels in, oriented quads out),
`createWhisperSpeechToText` (language now required; an unknown locale is sent
as `en`) and `createLLMChatSession` (one session, `resetOnTurn`, thinking off),
with weights from the `models` registry through `download()`. The package
throws while its entry evaluates when the native module is missing (visionOS),
so every caller goes through `loadExecutorch()` in
packages/app/features/capture/executorch-runtime.native.ts, which also turns
the package's default-on download analytics off.

Native: 1.0 downloads its prebuilt libraries in a postinstall
(`scripts/download-libs.js`), so the root `package.json` trusts it and carries
its build config (`react-native-executorch`: backends xnnpack, coreml, vulkan;
libs opencv). MLX is off because the SwiftPM build cannot put `mlx.metallib` in
the main bundle where MLX looks for it. The SwiftPM manifest
(patches/react-native-executorch@1.0.0.patch) and tooling/ios-spm.mjs were
rewritten for 1.0's layout; neither has been through a macOS build yet, and the
OCR, Whisper and on-device tutor paths need a device run. 1.0 peers
`react-native-worklets <0.14`; the catalog runs 0.14.2 (reanimated 4.8 needs it).

## `react-native-blob-util`

1.2.0. ExecuTorch 1.0's own downloader (a required peer); ships its own
Package.swift. Linked on iOS and Android, unlinked on visionOS with ExecuTorch.

## `react-native-executorch-expo-resource-fetcher` (removed)

Dropped with the move to executorch 1.0, which has no adapter layer and
downloads through react-native-blob-util; 0.11 imports the removed
`react-native-executorch/legacy` entry. The notes below are history.

0.9 moved resource fetching behind a pluggable adapter that the HOST APP must
register via `initExecutorch` — the core package ships no default, so without
this every model load fails with "ResourceFetcher adapter is not initialized"
(code 186) and both the OCR and Whisper paths die. The adapter is pure JS
(lib/*.js only, no android/ios/podspec), so it adds no native surface; it
reads through expo-file-system + expo-asset, which `expo` already depends on
and autolinks. Latest published adapter is 0.9.1 against core 0.9.3 — its
peer on the core is "*", and the two ship on independent release trains.
Its own release train, which is why the numbers do not match the line above.
Held with it: the fetcher registers into executorch's runtime.

## `yjs`

whiteboard (doc 23 §5's `LearningCanvas` renderer). Quickdraw ships one
engine and two bindings off it, cut from the same version — `@quickdrawjs/
react` mounts it into a div, `@quickdrawjs/react-native` serves the SAME
engine as an inlined HTML page inside a WebView. They must move together:
the RN package's board HTML is generated from `@quickdrawjs/core` at pack
time, so a version skew is two different engines drawing two different
snapshot shapes, and a board saved on a phone would not open on the web.

Quickdraw is on 0.3.0 (all three). The engine page doubled in size, but the
two internals below are unchanged — `pts` is still seeded `[0,0,pressure]` and
strided by three, `#board` and `Editor._bind()` are still there — and
`stroke-of.test.ts` (which reads the vendor's file as text) passes.

THE THREE PINS BELOW ARE EXACT — no caret, no tilde — and that is a
correctness requirement rather than caution, because two seams in this repo
read parts of these packages that are not in their public contract:

  packages/ui/xr/stroke-of.ts reads the INTERNAL shape of a stroke record.
    `ShapeRecord.props` is typed `Record<string, any>` in `@quickdrawjs/
    core`, so `props.pts` — `[[dx, dy, pressure], …]`, with `x`/`y` on the
    record as the origin — is a layout the package never promises. It was
    read out of `board-html.generated.js` and is what the headset draws its
    `ViroPolyline`s from. A patch release may change it and be within its
    rights; a caret would take that change silently.

  packages/ui/whiteboard-board.native.tsx hosts the page itself, from
    `BOARD_HTML` + `createBridge` rather than from the `<Quickdraw>`
    component, because the component cannot be given a pointer (its
    `handlers` map has no input verb, and passing a ref through
    `webviewProps` REPLACES the vendor's own and kills the bridge). It also
    dispatches real `PointerEvent`s at `#board`, which is where
    `Editor._bind()` binds its whole pointer set — again, read from the
    generated page, not from a documented API.

`stroke-of.ts` is defensive and skips a record it does not recognise, so the
failure mode of a silent bump is a child's strokes missing from the headset
with nothing thrown — which is why the version is held still and the bump is
made deliberately, against `stroke-of.test.ts` and the pointer path.

`react-native-webview` is Quickdraw's own peer on native and the version is
`expo@58.1.4`'s `bundledNativeModules.json` entry (14.0.1):
it is a native module, so the SDK's pin is the compatibility statement and
`expo install` would choose exactly this.
The board's document, and the reason it is a CRDT rather than a JSON blob:
Quickdraw's own sync page settles contention per record, last writer wins,
and a `Y.Map` keyed by record id is exactly that rule with merge, offline
reconnect and an origin-scoped undo stack already solved. It is also the
transport-agnostic shape — a provider is a constructor call, not a rewrite.

No `y-websocket`/`y-indexeddb` here on purpose. This workspace has no
WebSocket service, and IndexedDB does not exist on React Native, so both
would be a dependency for a path nothing takes. Persistence is one encoded
update through the storage this feature already has.

## `next`

web

## `uniwind`

styling (Uniwind — Tailwind 4 only; uniwind pins @tailwindcss/node to the
exact tailwindcss version below, so bump the two together or not at all)

## `three`

3D / avatar renderer (doc 22). Pinned exactly, and bumped only by a
reviewed PR with golden diffs attached: r186 removes PCFSoftShadowMap on
WebGPU and changes PhysicalLightingModel.direct(), both of which move the
avatar's look. See docs/pack/22-embodied-tutor-avatar-spec.md §4 and §6.
Now r188 (`@types/three` 0.187, the newest types). It typechecks and builds;
`probe:shaders`, `probe:shaders:webgpu` and `golden:compare` have NOT been run
for the r186 → r188 step and must be before this ships, per the rule above.

## `gsap`

marketing site (apps/web-vite) — motion + globe. R3F 9 declares Expo peers
(expo-gl, react-native, expo-file-system) because it ships a native
renderer; this app is web-only, so those peers are intentionally unmet.

## `@gsap/react`

Kinetrell's web entry (`kinetrell/web/gsap`, re-exported by @acme/motion/web)
imports `useGSAP` from here at module top, so any bundle reaching the
motion web wrapper needs it. 2.1.2 is npm latest (2026-11-04) and sits in
Kinetrell's `>=2.1.2 <3` peer range.

## `@tanstack/react-query`

state / data

## `@tanstack/react-table`

v9 (9.3.3). Tables register their features: `dataTableFeatures` in
packages/ui/DataTable.tsx (sorting, row selection, column visibility, and
`columnMeta` for `numeric`/`widthClass`, replacing the old global `ColumnMeta`
augmentation) and callers build with `useTable({ features: dataTableFeatures, … })`.
`ColumnDef`/`Row`/`Table` exported from `@acme/ui` are bound to that feature
set. No sorted, filtered or paginated row model is registered: every caller
sorts on the server (`manualSorting`), and without those features the table
cannot filter or page, so `manualFiltering`/`manualPagination` went away.
Sorting, selection and visibility were checked against table-core directly; a
rendered check of the leads and draft-queue tables is still worth doing.

## `@tanstack/react-router`

Marketing-site routing + SSR (ADR-001). Start is Router plus a server, so
`src/routes` + createFileRoute + routeTree.gen.ts are the same artefacts in
both — the SPA fallback (Lane B) is a plugin swap, not a rewrite.

## `@metavr/layout-compat`

Meta VR Layout SDK JS halves, quest flavor only (apps/mobile
src/spatial/metaWindows.ts). Same pins as Harlem Might's lockfile; the
native AARs come from the metavrx BOM in android/app/build.gradle.

## `qrcode`

Handoff QR (doc 36 §2 / doc 37 §2): pure-JS encoder only — `create()` gives
the module matrix synchronously and the panel draws it with kit Views, so
one universal component serves web and native with no react-native-svg on
the web bundle (see TrendLine.web.tsx's header for why that import is fatal
under Turbopack).

## `server-only`

backend / cms
The build-time tripwire on repositories/services (doc 11 §6). On native the
leak this catches isn't server actions — it's Payload credentials and
inference keys ending up readable inside an app binary.

## `@payloadcms/tanstack-start`

The super admin's mount (ADR-003). Its `payload` peer is an EXACT pin, not a
range, so the whole `@payloadcms/*` family moves together (now
`4.0.0-canary.20261219`, the newest 4.0 build; `beta.15` is older) or install
fails outright. That canary removed the top-level `sharp` option (Payload
refuses to boot with it): image work is `@payloadcms/transformer-sharp`
registered under `upload.transformers`. `handleServerFunctions` now answers
with a Flight `Response`, returned as is from the admin's server function. The
generated import maps were updated by hand (the `RecentlyViewed*` widgets are
`ActivityWidget` + `CollectionFilter`, plus `WelcomeWidget` and the upload
dropzone); regenerate them with `payload generate:importmap` on Node 24.

`graphql` stays on 16 (16.15.0): payload, `@payloadcms/next` and
`@payloadcms/tanstack-start` all peer `graphql ^16.8.1`, so 17 is not
installable beside them.

## `pg-boss`

The job runner (doc 12 §6 · docs/design/jobs.md). Same Postgres, `jobs`
schema. 12.43.0 declares schema 49; `PGBOSS_SCHEMA_VERSION` moved with it and
packages/payload/migrations/jobs_pgboss_schema_42_to_49.sql (generated by
pg-boss's own planner) must be applied before a build pinning it deploys. Its own `pg` dependency is `^8.23.0`, which is the line above
exactly — one driver in the workspace, not two, so the queue and the
repositories cannot disagree about how a timestamp comes back.

## `better-auth`

1.7.31. From 1.7.5 Better Auth no longer writes `account."issuer"`, which the
1.7.2 DDL made `text not null` with a unique index on (issuer, accountId), so
every account insert would fail against the old schema. `auth generate` was
run for 1.7.2's tables and for 1.7.31 against a scratch PostgreSQL 16: that
column and index are the only difference. `better_auth_tables.sql` now records
the 1.7.31 output, and `better_auth_account_issuer.sql` migrates a live
database in two phases (relax NOT NULL before the deploy, drop the column and
index after it). The adapter preflight names that file.

## `auth`

The Better Auth CLI, and yes it is called `auth`. `@better-auth/cli` was
renamed to the bare `auth` package at v1.6 and the old name stops at 1.4.22,
so "install the CLI matching better-auth@1.7.1" means this line and not that
one. Same version as `better-auth` above on purpose: it generates the DDL for
the adapter shipped in that exact release.

## `@sentry/nextjs`

observability (doc 12 §7 · docs/design/slo.md). @sentry/nextjs is on 11.x
(`withSentryConfig` now comes from `@sentry/nextjs/config`; `tunnelRoute` still
works but is deprecated in favour of `tunnel: true` + `serveTunnelIntegration`).
@sentry/react-native's newest release, 8.40.2, is still built on
@sentry/core 10.78, so the two SDKs no longer share a core version until an
11-based React Native SDK ships; events from both still reach the same
project. Its Package.swift patch (dynamic Sentry framework) was re-made for
sentry-cocoa 9.37.1.

Neither SDK initialises without a DSN, so a checkout with no SENTRY_DSN /
EXPO_PUBLIC_SENTRY_DSN runs with the reporter off rather than half on.

## `typescript`

HELD ON 6 (6.0.3). TypeScript 7.1.2 is npm latest and `tsc` 7 typechecks the
whole workspace clean, but its package no longer exports the compiler API
(`require('typescript')` returns only `version`), and typescript-eslint 8.76.0
(latest and canary) and eslint-config-next 16.5.3 peer `typescript <6.1.0` and
load that API: with 7 installed every `eslint` run crashes in
`@typescript-eslint/typescript-estree`. Move when typescript-eslint supports 7.
Next 16.5 itself already handles 7 (it type-checks through the CLI).

## `esbuild`

Dev-only probes: avatar shader compilation/browser rendering and the
business studio DOM gesture regression. None reaches a shipped bundle.

## `playwright-core`

Same version the catalog's `playwright` depends on, so this installs nothing new. Named
because tooling/web-designer-pro (shoot, matrix, filmstrip, fallback) and
tooling/check-font-fallbacks.mjs require it from the repo root; relying on
the hoisted transitive copy would be a phantom dependency.

## `@types/node`

Typed against the OLDEST Node major `engines.node` allows (^24.15.0 ||
^26.0.0), which is also the one CI runs (.nvmrc 24.19.0): @types/node 26 would
type APIs that do not exist on the Node 24 deployments the repo supports.

## `eslint`

ESLint 10. eslint-plugin-react 7.37.5 (npm latest) still calls
`context.getFilename()` and `context.getSourceCode()`, which ESLint 10 removed,
so patches/eslint-plugin-react@7.37.5.patch falls back to `context.filename` /
`context.sourceCode`; every other rule already used the compat helpers.
eslint-plugin-import 2.32.0 and eslint-plugin-jsx-a11y 6.10.2 still peer
`eslint` ^9 but run clean under 10.

## `vite`

Vite 8.4 + plugin-react 6, required by @payloadcms/tanstack-start (it peers
vite >=8, @vitejs/plugin-react ^6 and @vitejs/plugin-rsc ^0.5.21). The
earlier 7.x pin existed only because plugin-react 4.7.0 stopped at ^7;
bumping both together removes that ceiling. @storybook/builder-vite@10.5.8
peers ^5||^6||^7||^8, so Storybook rides along.

## `@vitejs/plugin-rsc`

The React Server Components environment the Payload admin renders in
(ADR-003). `@payloadcms/tanstack-start` peers `^0.5.21`; this is the
version its own demo ships against, which is the only combination anyone
has run.

`react-server-dom-webpack` is NOT here, although plugin-rsc names it as an
optional peer and the Payload demo declares it. plugin-rsc vendors its own
copy (node_modules/@vitejs/plugin-rsc/dist/vendor/react-server-dom/) and
never resolves the bare specifier; adding then removing it produced a
byte-identical `dist/client/index.js` (md5 e5d5b495…), so it was carrying
nothing but install weight and an unmet `webpack` peer.

## `uniwind` / `tailwindcss`

Held at tailwindcss 4.3.3 (4.3.5 is out) because uniwind 1.14.1, the newest,
pins `@tailwindcss/node` and `@tailwindcss/oxide` to exactly 4.3.3; see the
`uniwind` note above.

## `react-native-web`

0.21.4, Expo SDK 58's `bundledNativeModules.json` line. 0.22.0 adds an
`exports` map that blocks the deep imports `@expo/html-elements` 58 makes
(`react-native-web/dist/exports/Text/TextAncestorContext`,
`dist/modules/usePlatformMethods`), which broke the web build and the
business-studio DOM test.

## `react-visionos`

`npm:react@19.2.3`, held on purpose: it must equal the React renderer the
vendored `@reactvision/react-native-visionos` 0.88.0-moyo.0 bundles
(apps/mobile/metro.config.js routes visionOS's React to it).

