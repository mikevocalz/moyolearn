#!/usr/bin/env bash
# Builds the Expo XCFrameworks that the iOS SwiftPM build links and npm does not ship.
#
# Expo's SwiftPM autolinking plugin (expo/scripts/spm) links every Expo module that
# mixes Swift and Objective-C as a prebuilt XCFramework pair (Debug + Release). On
# npm only expo-modules-core, expo-file-system, expo-font, expo-image,
# expo-image-manipulator and (since 58.0.9) expo-print carry them. This script builds the rest with Expo's own
# pipeline (`et prebuild`, tools/src/prebuilds in expo/expo) from the expo commit
# the installed packages were published from.
#
# The plugin refuses to mix precompiled modules from different places with the
# ExpoModulesCore they compile against, so ExpoModulesCore and every precompiled
# module the app links are built here together, into one directory. Point
# EXPO_PRECOMPILED_MODULES_PATH at "$OUT" when running `react-native spm`.
#
# Usage: tooling/expo-prebuilds/build.sh <work-dir> <out-dir>
# Needs: Xcode 27.1+, node 24, git, network. Takes ~30 min on an M-series Mac.
set -euo pipefail

WORK=${1:?work dir}
OUT=${2:?out dir}
REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)
HERE="$REPO_ROOT/tooling/expo-prebuilds"

# expo-commit.txt is expo/expo's "Version packages (sdk-58)" commit of
# 2026-12-16 (#55421), the release that published expo 58.1.4,
# expo-modules-core 58.2.3 and expo-modules-jsi 58.0.24. Every package built
# below has the same version in its package.json at this commit as the one the
# app installs (checked against node_modules on 2026-12-21). Move the pin
# whenever an Expo patch release changes any of them: the SPM plugin refuses
# headers built from another expo-modules-jsi.
EXPO_COMMIT=$(tr -d '[:space:]' < "$HERE/expo-commit.txt")
RN_VERSION=$(node -p "require('$REPO_ROOT/node_modules/react-native/package.json').version")

# The modules the app links precompiled. Keep in step with the plugin's
# "paired runtime frameworks" line in `react-native spm` output.
PACKAGES=(
  unimodules-app-loader
  expo-task-manager
  expo-background-task
  @expo/ui
  expo-file-system
  expo-font
  expo-image
  expo-image-manipulator
  expo-print
)

mkdir -p "$WORK"
WORK=$(cd "$WORK" && pwd -P)
EXPO="$WORK/expo"
if [ ! -d "$EXPO/.git" ]; then
  git init -q "$EXPO"
  git -C "$EXPO" remote add origin https://github.com/expo/expo.git
fi
git -C "$EXPO" sparse-checkout init --cone
git -C "$EXPO" sparse-checkout set \
  tools bin apps/bare-expo patches scripts \
  packages/expo packages/precompile packages/expo-modules-core packages/expo-modules-jsi \
  packages/expo-modules-autolinking \
  packages/@expo/json-file packages/@expo/osascript packages/@expo/plist \
  packages/@expo/internal-scripts packages/@expo/require-utils packages/@expo/platforms \
  packages/unimodules-app-loader packages/expo-task-manager packages/expo-background-task \
  packages/expo-ui packages/expo-file-system packages/expo-font packages/expo-image \
  packages/expo-image-manipulator packages/expo-print
git -C "$EXPO" fetch -q --depth 1 --filter=blob:none origin "$EXPO_COMMIT"
git -C "$EXPO" checkout -q --force FETCH_HEAD

# ExpoImage's prebuild currently leaves a dynamic libdav1d dependency unembedded
# in the app. Keep AVIF enabled through libavif's default libaom codec until
# Expo publishes a correctly paired libdav1d framework artifact.
node "$REPO_ROOT/tooling/patch-expo-image-avif-dependency.mjs" "$EXPO/packages/expo-image/spm.config.json"

# expo-task-manager ships no spm.config.json; ours comes from the patchedDependencies patch.
cp "$REPO_ROOT/node_modules/expo-task-manager/spm.config.json" "$EXPO/packages/expo-task-manager/spm.config.json"

# The pipeline resolves react-native (and Hermes' version) from apps/bare-expo.
# Lend it the app's own copy so the artifacts match what the app links.
mkdir -p "$EXPO/apps/bare-expo/node_modules"
ln -sfn "$REPO_ROOT/node_modules/react-native" "$EXPO/apps/bare-expo/node_modules/react-native"

# expo/expo is a pnpm workspace (devEngines pins pnpm 12.2.1), and its own
# tooling spawns a bare `pnpm` from PATH: tools/bin/expotools.js rebuilds
# itself with `pnpm run build`, and the prebuild pipeline runs XcodeGen through
# `pnpm run xcodegen`. This repository installs with Bun, so no runner provides
# pnpm any more; without one on PATH that spawn fails with ENOENT and expotools
# reports only "Rebuilding failed:". Install the pinned pnpm into the work dir
# and put it first on PATH for everything below.
PNPM_VERSION=12.2.1
PNPM_PREFIX="$WORK/pnpm-$PNPM_VERSION"
PNPM_BIN="$PNPM_PREFIX/node_modules/.bin"
cd "$EXPO" # pnpm refuses to run inside this Bun-pinned repository
if [ "$("$PNPM_BIN/pnpm" --version 2>/dev/null)" != "$PNPM_VERSION" ]; then
  rm -rf "$PNPM_PREFIX"
  npm install --prefix "$PNPM_PREFIX" --no-save --no-audit --no-fund --ignore-scripts "pnpm@$PNPM_VERSION" >/dev/null
  # pnpm 12 ships a placeholder bin that its own preinstall swaps for the
  # platform's native binary. Run that one script explicitly (npx used to), so
  # it neither depends on npm's install-script policy nor runs anything else.
  node "$PNPM_PREFIX/node_modules/pnpm/install.js"
fi
export PATH="$PNPM_BIN:$PATH"
[ "$(pnpm --version)" = "$PNPM_VERSION" ] || { echo "pnpm $PNPM_VERSION is not first on PATH" >&2; exit 1; }

pnpm install --filter 'expotools...' --filter 'expo-modules-core...' --ignore-scripts
# --ignore-scripts skips every workspace build, so build the ones expotools
# loads from build/. At the expo-commit.txt pin that includes
# expo-modules-autolinking/internal/prebuiltArtifactPaths, and autolinking
# needs @expo/platforms and @expo/require-utils built first.
for pkg in @expo/json-file @expo/osascript @expo/plist \
  @expo/platforms @expo/require-utils expo-modules-autolinking; do
  (cd "packages/$pkg" && pnpm run build)
done

CI=1 node tools/bin/expotools.js prebuild --react-native-version "$RN_VERSION" "${PACKAGES[@]}"
node tools/bin/expotools.js prebuild prune all

# Keep only the composed artifacts, in the layout the plugin reads:
# <package>/output/<debug|release|headers>/xcframeworks/*
# .spm-deps/<product>/<debug|release>/<product>.xcframework
# The plugin takes a module's SwiftPM dependencies (libavif, SDWebImage, ...)
# from $EXPO_PRECOMPILED_MODULES_PATH/.spm-deps and falls back to the copy the
# npm package bundles. Dropping .spm-deps made the app embed expo-image's
# bundled libavif, built against libdav1d, next to our libaom ExpoImage build,
# and dyld exited it at launch on the missing libdav1d.framework.
rm -rf "$OUT"
mkdir -p "$OUT"
rsync -a --prune-empty-dirs \
  --include='*/' --include='*/output/*/xcframeworks/**' --include='@expo/*/output/*/xcframeworks/**' \
  --include='.spm-deps/**' \
  --exclude='*' \
  "$EXPO/packages/precompile/.build/" "$OUT/"
echo "Expo XCFrameworks written to $OUT"
