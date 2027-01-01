# NYC-Tron UI in Moyo

Moyo's UI controls come from [NYC-Tron UI](https://github.com/mikevocalz/NYC-Tron-UI)
([`release/v2-stable`](https://github.com/mikevocalz/NYC-Tron-UI/tree/release/v2-stable)).
Moyo's own code provides two things around it:

| Layer | Package | What it holds |
| --- | --- | --- |
| Controls | `@nyc-tron/ui`, `@nyc-tron/core` | Button, IconButton, Card, Badge, Banner, EmptyState, TextField, Textarea, Select, Checkbox, Switch, SegmentedControl, Dialog, Sheet, Lightbox, MenuButton, DataTable, Toast and the rest |
| Semantic HTML | `@acme/ui/html` | Page, Main, Header, Nav, Section, Article, headings, Form, Label, FileInput, Table, the styled `Text`/`Heading`/`Container`, and the web host Tron renders through |
| Moyo's look | `@acme/app/components` (`tron-styles.ts`) | Class strings and target sizes that give Tron controls Moyo's neubrutalist look |

Product components in `packages/app/components` (PlanCard, TutorStage, Composer,
DashboardShell and others) are built from these three layers. The old Moyo kit
primitives were deleted when Tron replaced them, and `bun run check:tron` stops
them from coming back.

## What is vendored

| Tarball | Source | sha256 |
| --- | --- | --- |
| `vendors/nyc-tron-core-2.0.0-9c32d98.tgz` | `release/v2-stable` @ `9c32d98984d9dbd8851796a8b3d1586e8dd4ada2` | `0013e62c562548a77290f97214e2f3509db0b823a708cb6c91f536ab4500aeee` |
| `vendors/nyc-tron-ui-2.0.0-9c32d98.tgz` | `release/v2-stable` @ `9c32d98984d9dbd8851796a8b3d1586e8dd4ada2` | `746b5f900f2b2240d6f653ecc7481d12809a0a3977a9f47f76f24b5b9c83dcae` |

Both packages are `"private": true` upstream: they are release tarballs and are
never published to npm. The root `package.json` pins them through `overrides`
(`file:./vendors/…`) and the workspace catalog (`2.0.0`).

### Refreshing the tarballs

1. Check out the branch and build it:
   `git clone -b release/v2-stable https://github.com/mikevocalz/NYC-Tron-UI && cd NYC-Tron-UI && pnpm install && pnpm build`.
2. Pack the two packages with the repo's own packer, which checks each tarball
   and writes `SHA256SUMS`:
   `node tooling/pack-release.mjs ../tron-packs --packages core,ui`.
   Do not use a plain `npm pack`, because the release packer stages licenses and
   notices that a raw pack leaves out.
3. Copy the tarballs into `vendors/`, named `nyc-tron-<pkg>-<version>-<short-sha>.tgz`.
   Point the two `overrides` entries in the root `package.json` at them, and set
   the catalog versions.
4. Run `bun install`. Then run `sha256sum vendors/nyc-tron-*.tgz` and update the
   tables here and in `vendors/README.md`.
5. Re-run the checks: `bun run lint` (includes `check:tron` and `check:targets`),
   `bunx turbo run typecheck`, and `node tooling/tron-host/dom-check.mjs`.
   A new Tron release can add a `react-native` import that the web host does
   not cover yet. To find it, list every name Tron imports:
   `grep -rhoE 'import \{[^}]*\} from "react-native"' node_modules/@nyc-tron/ui/dist`.

## The web host (why Tron renders as real HTML on web)

Tron components are React Native components: each one is a `View`, `Text`,
`Pressable` or `TextInput` with Tailwind classes in `className`. On native,
Uniwind reads that prop. On web, react-native-web 0.21 builds the DOM `class`
only from `style` and silently drops `className`. Without the host, every Tron
control on Next and Vite rendered unstyled, and every press control rendered as
a `<div role="button">`.

`packages/ui/html/tron-host.web.tsx` (exported as `@acme/ui/html/tron-host`) is
react-native-web with its host components replaced:

- **View, ScrollView, FlatList, Image, TextInput, Switch, ActivityIndicator, Animated.\***
  are react-native-web's own components. Each one turns `className` (and
  `contentContainerClassName`) into a styleq `{ $$css: true }` entry, the same
  contract Uniwind's web components use. React-native-web already maps roles to
  semantic tags (`header`→`<h2 aria-level>`, `article`→`<article>`,
  `list`→`<ul>`, `navigation`→`<nav>`, `form`→`<form>`). It also maps
  `nativeID`→`id` and `accessibility*`→`aria-*`.
- **Text** renders a `<span>`, not react-native-web's top-level `<div>`, so a
  label inside a button stays phrasing content.
- **Pressable** renders a real `<button type="button">`, or an `<a href>` when
  Tron passes `href`. It keeps the Pressable contract:
  - `style` and `children` can be functions of `{ pressed, hovered, focused }`.
  - `onPress` runs on click, so Enter and Space work natively. `onPressIn`/`onPressOut`, `onLongPress`, `onHoverIn`/`onHoverOut`, focus and blur also work.
  - `disabled` becomes the native attribute.

  A Pressable nested inside another one renders a focusable `<div>` that keeps
  its role, because the HTML parser re-parents a button inside a button and
  hydration breaks.

The bundlers send `react-native` to the host **only when the importing file is
inside `node_modules/@nyc-tron/**`**. App code keeps plain react-native-web.
Every hook implements one rule, defined in `tooling/tron-host/shared.cjs` and
tested in `tooling/tron-host.test.mjs`:

| App | Bundler | Hook |
| --- | --- | --- |
| `apps/web-vite`, `apps/storybook` | Vite 8 | `tooling/tron-host/vite.mjs`: a `resolveId` plugin keyed on the importer. It also excludes `@nyc-tron/ui` from dependency pre-bundling, which uses its own resolver, and bundles it for SSR. |
| `apps/web` | Next 16 (Turbopack) | `tooling/tron-host/turbopack-loader.cjs` under `turbopack.rules`, conditioned on `node_modules/@nyc-tron/(ui\|core)/dist/`. It rewrites those files' `react-native` imports, because Turbopack's `resolveAlias` is global. It also prepends `"use client"` to Tron's component modules, because the dist ships none and a server component rendering a Tron control would fail on its hooks. `transpilePackages` lists both Tron packages. |
| `apps/mobile` (Expo web) | Metro | `tooling/tron-host/metro.cjs` wraps `resolveRequest` for `platform === 'web'` only. iOS, Android and visionOS resolve real `react-native`, where Uniwind handles `className`. |

`node tooling/tron-host/dom-check.mjs [fixture] [--jsdom]` builds a fixture
through Vite with the host and prints the HTML it renders. The fixtures in
`tooling/tron-host/fixtures/` cover the Tron controls, the Moyo look stories,
the forgot-password form, and (under jsdom) an open Dialog.

## Styling rules

1. **Import each control from its exact subpath**, for example
   `import { Button } from '@nyc-tron/ui/components/Button'` or
   `import { Badge } from '@nyc-tron/ui/components/feedback/Badge'`. The
   package root exports only five components, and a deep `dist/` path skips the
   platform conditions. `check:tron` checks every specifier against the
   package's `exports` map.
2. **Tron does not merge classes.** `joinClasses` is a plain join, so a
   conflicting utility (`border` against `border-2`, `p-4` against `p-5`) is
   decided by stylesheet order, not by your intent. Use `className` only to add
   utilities that don't conflict. To restyle a control, pass `unstyled` with a
   full recipe. The look helpers do this for you.
3. **Moyo's look comes from `tron-styles.ts`, spread first:**

   ```tsx
   <Button {...buttonLook({ variant: 'outline', size: 'sm', className: 'flex-1' })} title="Cancel" onPress={onDone} />
   <IconButton {...iconButtonLook({ variant: 'ghost' })} aria-label="Close" icon={<X size={18} />} onPress={close} />
   <Card {...cardLook({ elevation: 'flat' })}>…</Card>
   <Badge {...badgeLook('attention')} label="Needs you" />
   <EmptyState illustration={<View aria-hidden className={emptyStateIconTile}><Inbox /></View>} title="…" />
   ```

   The file holds strings and props only, never components. The helpers are:
   `buttonLook` (variants primary, accent, outline, ghost, highlighter, danger;
   sizes sm, md, lg, xl), `iconButtonLook`, `cardLook` (which also sets
   `role: 'article'`), and `badgeLook` (tones neutral, primary, accent, success,
   attention, inverse, danger). The constants are `bannerFrame`, `statusTile`,
   `statusGlyph`, `fieldFrame`, `avatarFrame`, `skeletonPulse`,
   `statCardFrame`, `emptyStateIconTile` and `TARGET`.
4. **Target sizes go through `targetSize`**, which Tron applies as an inline
   min-width and min-height that beats any class. The look helpers set the
   band: sm and md 44, lg 48, xl 56. A K–2 surface passes
   `targetSize: TARGET.young` (72). `check:targets` fails on a Tron Button or
   IconButton that carries neither a look helper nor `targetSize`, and on a
   `TARGET` value that drifts from the token.
5. **Loading:** with `unstyled`, Tron does not draw its own spinner. Pass
   `icon={loading ? <Spinner size="sm" label="Loading" /> : undefined}` from
   `@nyc-tron/ui/components/feedback/Spinner`. `loading` and `disabled` still
   drive `aria-busy` and `aria-disabled`.
6. **Fields need ids.** A TextField requires `id`: use a stable string, or a
   key-derived id inside a `.map`. A Textarea has no label of its own, so wrap
   it in `forms/Field` and spread its `controlProps`.
7. **Toasts:** call `notify.success(…)` (and the other variants) from
   `@acme/app/components`. It writes to one Tron toast store, which
   `<Toaster />` (Tron's `ToastProvider`) renders once at the app root.
8. **No raw elements in shared code.** Use `@acme/ui/html` for semantics
   (`Button` there is the bare `<button>` element; `FileInput` is
   `<input type="file">`) and Tron for controls. `check:tron` fails on a raw
   `<button>`, `<input>`, `<select>`, `<textarea>` or `<option>` outside
   `packages/ui`, on a press or input control imported from `react-native`
   outside a `.native`, `.ios` or `.android` fork, and on any toast library
   other than Tron.

## The token contract

Tron emits classes against `--color-*` and `--radius-*` variables that the app
owns. `packages/theme/theme.css` (with `theme-native.css` for Uniwind)
defines every one of them, so Tron controls pick up Moyo's palette, dark mode,
dial and role overrides with no Tron theme provider:

| Tron utility | Moyo token |
| --- | --- |
| `bg-primary`, `text-on-primary`, `bg-primary/10` | `--color-primary`, `--color-on-primary` (burgundy) |
| `bg-surface-raised`, `bg-surface-sunken` | `--color-surface-raised`, `--color-surface-sunken` (paper) |
| `border-border` | `--color-border` (ink, so Tron's 1px line reads as a hard outline) |
| `text-text`, `text-text-muted`, `text-text/50` | `--color-text`, `--color-text-muted` |
| `bg-danger`, `text-on-danger` | `--color-danger`, `--color-on-danger` |
| `text-accent`, `bg-accent/10` | `--color-accent` |
| `text-info`, `text-success` | `--color-info` (#0C6A68 / #6FCAC5), `--color-success` (#28613A / #7DB98B) |
| `border-focus`, `ring-focus`, `outline-focus` | `--color-focus` |
| `rounded-control`, `rounded-card` | `--radius-control` (0.375rem), `--radius-card` (0.625rem) |

Do **not** mount `TronThemeProvider`. It would write Tron's default
`--color-*` values over Moyo's. Tron's class strings live in
`node_modules/@nyc-tron/ui/dist`, and each app's Tailwind entry carries
`@source` for that path: `apps/web/app/globals.css`,
`apps/web-vite/src/globals.css`, `apps/storybook/globals.css` and
`apps/mobile/global.css`.

## Known differences from the old kit

- Haptics on press and the PressScale entrance motion are not part of Tron
  controls.
- On web, Tron's Select is a custom combobox with a listbox popup, not a native
  `<select>`.
- Tron's MenuButton is an anchored popover on every platform. The old kit used
  the system menu on native.
- The old IconButton drew 32pt and 40pt boxes. Tron never draws one under its
  44pt target.
- InspectorSection is controlled: hold the open state at the call site.
- DataTable owns its table. Columns are `TronColumnDef`, sorting from the
  server goes through `serverSorting`, and loading, error and empty states are
  rendered around it.
