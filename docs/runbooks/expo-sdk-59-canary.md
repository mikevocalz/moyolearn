# Expo SDK 59 canary qualification

This is an isolated draft. Do not merge, run EAS Build/Update/Submit, publish, or
deploy it. The Vercel configs opt out this branch. Expo updates are disabled and
the canary has a separate runtime version. Use a local or test backend and
synthetic accounts for any interactive test. The checked-in EAS profiles point
at live auth and app URLs. The bundle identifiers are unchanged, so use an
emulator or a dedicated test device without the production app installed.

## Pinned candidate

- Expo and SDK modules: `59.0.0-canary-20261202212253-0a54c1b2aa55839ae9b668e6412fa888ee8e7ac9`
- React Native: `0.89.0-rc.4` (Expo's own bundle matrix)
- React Native Web: `0.22.0-canary-20261202-18668de`
- React and React DOM retain the repository's single `19.3.1` patch level. `expo-horizon-core` remains at
  `58.0.1`; npm has no canary tag for it. Validate it on Quest.
- Expo Metro uses the exact canary version for both Expo and Uniwind.

Retained the repository's native vendors and re-applied SDK 59-specific patches for
autolinking, SwiftPM, keep-awake, and Router toolbar guards against the published
sources. Screen capture and sharing now import their frameworks upstream. Task
Manager ships its own SwiftPM descriptor, and Image Picker removed the old
status-bar controller. Verify those changed native paths in Xcode before claiming
parity. The React Native SwiftPM patch was rebased onto the RC and validated by a
frozen install. Spark desktop is not
part of this qualification.

## What this does and does not qualify

- The frozen mobile dependency install passed with Graphite/Dawn assets staged,
  and all 78 tests in the mobile workspace suite passed. Mobile typecheck passes
  with typed splash keyframes and a guarded Viro thumbstick scroll handler. Expo validation flagged
  three deliberately retained repository pins: Sentry 8.36.0, keyboard controller
  1.22.9, and SVG 15.16.0. Review the device impact before replacing their native
  patches with versions recommended by the canary.

- 23 source tests passed for conference admission policy, geometry, and board
  motion dispatch. 52 additional source tests passed for routes, storage
  separation, and the developer hatch. Fifteen source assertions passed for
  stylus ray mapping and spatial pose. Six spatial-window config-plugin tests
  passed with the exact SDK 59 config plugins. These aren't device tests.
- The checked-in VisionCamera fork's advertised RN range does not admit the RC
  under standard prerelease matching. Vendor Nitro ABI, Skia/Worklets, camera
  permission/mount/resume/OCR and the real capture pipeline need native builds on
  Android and iOS.
- The Viro/spatial panel bundles advertise older Expo/RN peer ranges. The
  visionOS native package is still the vendored RN 0.88 fork. None of these peer
  declarations have been widened. A launch and render smoke test on each
  supported headset requires a compatible native vendor graph.
- Conference admission policy is covered. The conference hub currently sends
  users to their usual call link. There is no in-app live join path to qualify
  camera/audio, host/guest, reconnect, or picture-in-picture here.

## Reproduce

Use the root package manager pin (`pnpm@10.32.1`) and the checkout's Node pin.
Run a frozen install, then `pnpm --filter mobile typecheck` and
`pnpm --filter mobile test`. From `apps/mobile`, run `pnpm exec expo install --check`
and use `pnpm exec expo export --platform android` for a local JS bundle only.
Keep the tracked Android and visionOS trees intact. Compile native debug targets
using the repository's Android and iOS workflows, then manually verify camera
permission denial and re-entry, homework capture, and session continuity across
backgrounding and resize. No deployment is needed.
