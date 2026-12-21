# Dependency catalog notes

The version catalog moved from `pnpm-workspace.yaml` to the root `package.json` (`workspaces.catalog`) when the monorepo switched to Bun. JSON cannot carry comments, so the reasoning that sat beside each pin lives here. Keep it next to the pin's name when you change a version.

Overrides live in the root `package.json` `overrides`; patches in `patchedDependencies` (Bun keys them by exact version, so a version bump must rename the key, or the patch silently stops applying).

## `apps/desktop` (excluded from the workspace)

apps/desktop is a Legend Spark app on Expo SDK 55 / RN 0.83 with its own npm
lockfile; re-include it when Spark ships on Expo SDK 58 or later (ADR desktop/0001).

## Overrides

OVERRIDES LIVE IN package.json (`pnpm.overrides`), NOT HERE.

pnpm reads one of the two, and package.json wins when both exist — so the
block that used to sit here held four pins that were never applied to a
single install, with no warning. They have moved; JSON cannot carry a
comment, so the reasoning stays here:

  lightningcss 1.30.1 — uniwind and @expo/metro-config both drive it, and
    1.31 changed the serde structs ("expected an object-like struct named
    Specifier"). uniwind pins 1.30.1 exactly; this holds metro-config to the
    same copy.
  react / react-dom 19.3.0 — ALSO in `catalog:` below. An override outranks
    the catalog silently, so a bump in one place without the other gives a
    workspace whose declared version is not its installed one. Bump both.
  @expo/dom-webview 57.0.1 — expo declares it an optional peer at "*", so a
    stale 55.0.3 kept satisfying it while @expo/log-box@57 wants ^57.0.1.
  expo-asset 57.0.13 — react-native-executorch-expo-resource-fetcher asks for
    `>=12.0.0` as a peer and pnpm answered with an SDK 58 canary, which
    imports `expo/internal/bundle-origin`. That module does not exist in the
    57 runtime, and Metro failed the whole Android bundle on it.
  expo-file-system 57.0.5 — same package, same open peer range, same canary.
    It did not break the bundle, but expo-file-system is a native module and
    two JS copies against one native side is the next bug, not a safe state.

## `catalog`

One version per dependency, declared once. Every package.json uses `catalog:`.

## `@anthropic-ai/sdk`

runtime core (Expo SDK 58 — RN 0.88.0)

## `react-native-audio-api`

HELD — the next release of each of these four ships its own SwiftPM
Package.swift, and the one in patches/ that the iOS app build links against
(tooling/ios-spm.mjs) no longer applies on top of it. Upstream's manifests
differ in header products, package paths, iOS floor and source lists, and
audio-api 1.0 also downloads prebuilt codecs at resolve time. Taking them
means reconciling each manifest with ours and proving it in an iOS SwiftPM
build, not a version edit. Latest on 2026-11-25: svg 15.16.1,
keyboard-controller 1.24.0 (Expo SDK 58 itself expects 1.22.7),
enriched-html 1.2.0, audio-api 1.0.1.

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

## `react-freeze`

Declared explicitly even though react-native-screens already pulls it in:
`TutorPresence` imports `Freeze` directly, and a hoisted transitive is a
phantom dependency that disappears the day screens changes its own tree.
The version is the one screens resolves, so nothing new is installed.

## `react-native-executorch`

HELD AT 0.9.3 — 0.10.2 is published and is an API break, not a bump.
0.10 splits the flat export into subpaths (`react-native-executorch/cv`,
`/speech`, `/llm`, `/nlp`) and renames symbols: `OCRDetection` -> `OcrDetection`,
and `OCRModule`, `isAvailable`, `OCR_ENGLISH`, `SpeechToTextModule` and
`WHISPER_TINY_EN` are no longer on the root entry (a `/legacy` entry exists).
`packages/app/features/capture` imports all of those, so the migration is a
code change on the homework OCR path and has to be verified with a real model
init and an OCR inference on a device — not a version edit.

## `react-native-executorch-expo-resource-fetcher`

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
`expo@57.0.15`'s `bundledNativeModules.json` entry, not npm's latest (16.x):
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
r186 is published; taking it needs `packages/avatar`'s probe:shaders,
probe:shaders:webgpu and golden:compare run before and after, per the rule
above. It is not a version edit: r186's QuadMesh constructor now requires an
argument, which is a compile error in tutor-avatar-3d.native.tsx.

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

HELD AT 8.21.3 — 9.3.1 is published and is a rewrite, not a bump. v9 builds
tables through `useTable` with registered features and store subscriptions;
`useReactTable`/`getCoreRowModel` survive only on the `/legacy` entry, and
`ColumnDef`, `Row` and `Table` gain a features type parameter. DataTable,
its story, the ops leads table and the summary draft queue (about 1,500
lines) use sorting, row selection and column visibility, so the port needs
those checked in a rendered table, not only a clean typecheck.

## `@tanstack/react-router`

Marketing-site routing + SSR (ADR-001). Start is Router plus a server, so
`src/routes` + createFileRoute + routeTree.gen.ts are the same artefacts in
both — the SPA fallback (Lane B) is a plugin swap, not a rewrite. Start's
vite peer is `>=7.0.0`, which is why the `vite` entry below is 7.x.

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

The super admin's mount (ADR-003). Its `payload` peer is an EXACT pin —
`4.0.0-canary.33`, not a range — so this line and the `payload` line above
move together or install fails outright rather than drifting.

## `pg-boss`

The job runner (doc 12 §6 · docs/design/jobs.md). Same Postgres, `jobs`
schema. Its own `pg` dependency is `^8.23.0`, which is the line above
exactly — one driver in the workspace, not two, so the queue and the
repositories cannot disagree about how a timestamp comes back.

## `better-auth`

HELD AT 1.7.2 — 1.7.5 is published and breaks this schema, not the code.
`packages/payload/migrations/better_auth_tables.sql` is verbatim 1.7.2
`better-auth generate` output: `account."issuer"` is `text not null` with no
default, and there is a unique index on (issuer, accountId). 1.7.5 stopped
writing that column, so every insert into `account` fails — signup and OAuth
linking with it. Taking 1.7.5 means regenerating the DDL with its CLI and
migrating the column and index away per the 1.7 upgrade guide, against a
disposable database. That is a schema change, not a version bump.

## `auth`

The Better Auth CLI, and yes it is called `auth`. `@better-auth/cli` was
renamed to the bare `auth` package at v1.6 and the old name stops at 1.4.22,
so "install the CLI matching better-auth@1.7.1" means this line and not that
one. Same version as `better-auth` above on purpose: it generates the DDL for
the adapter shipped in that exact release.

## `@sentry/nextjs`

observability (doc 12 §7 · docs/design/slo.md). Two SDKs, one release train
— @sentry/nextjs 10.x and @sentry/react-native 8.x are cut together and
share @sentry/core, so they are bumped together or the two apps report
against different event schemas. @sentry/react-native 8.24.0 builds and
tests against react-native 0.86.2, which is the version in this catalog.

Neither SDK initialises without a DSN, so a checkout with no SENTRY_DSN /
EXPO_PUBLIC_SENTRY_DSN runs with the reporter off rather than half on.

## `typescript`

tooling

## `esbuild`

Dev-only probes: avatar shader compilation/browser rendering and the
business studio DOM gesture regression. None reaches a shipped bundle.

## `playwright-core`

Same version playwright 1.63.0 depends on, so this installs nothing new. Named
because tooling/web-designer-pro (shoot, matrix, filmstrip, fallback) and
tooling/check-font-fallbacks.mjs require it from the repo root; relying on
the hoisted transitive copy would be a phantom dependency.

## `@types/node`

Must stay on the Node major `engines.node` (>=24.15.0 <26) actually allows —
typing against 26 describes a runtime this repo refuses to start on.

## `eslint`

HELD on 9 — eslint 10.15.0 is published, but eslint-plugin-import 2.32.0,
eslint-plugin-react 7.37.5, eslint-plugin-react-hooks 7.0.1 and
eslint-plugin-jsx-a11y 6.10.2 (pulled in by eslint-config-expo and
eslint-config-next) all peer `eslint` at ^9 or lower.

## `vite`

Vite 8 + plugin-react 6, required by @payloadcms/tanstack-start (it peers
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

