// Fails when apps/desktop leaks into the root Bun workspace.
//
// apps/desktop runs Expo SDK 55 / RN 0.83.10 under Spark 0.0.2, with Moyo's
// CocoaPods port of Nitro v1; the root runs SDK 58 / RN 0.88 with upstream
// Nitro v1 through SwiftPM. If Bun ever adopts apps/desktop, one graph gets
// both Nitro builds and the root overrides rewrite Spark's pins. Three checks, all against committed files:
//   1. The root package.json's workspaces.packages still carries "!apps/desktop".
//   2. bun.lock has no `apps/desktop` workspace.
//   3. bun.lock names none of the packages only desktop installs.
// Shared names (react, expo) are expected in both graphs and are not checked.
// Usage: node apps/desktop/scripts/check-root-isolation.mjs [repo root]
// SOT: docs/desktop/adr/0001-spark-isolated-workspace.md
// SOT-KEYWORDS: desktop isolation bun workspace lockfile guard spark ci
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { lockedPackages, readBunLock } from "../../../tooling/bun-lock.mjs";

const root = resolve(process.argv[2] ?? join(import.meta.dirname, "../../.."));
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const lockfile = readBunLock(join(root, "bun.lock"));

const DESKTOP_ONLY = [
  "@legendapp/spark",
  "expo-desktop",
  "expo-desktop-config-plugins",
  "expo-desktop-metro-config",
  "expo-desktop-prebuild-config",
  "expo-desktop-template-bare-minimum",
  "react-native-macos",
  // The CocoaPods packaging of simdutf-swift exists only for desktop's Nitro
  // port; mobile gets simdutf-swift through SwiftPM.
  "simdutf-swift",
];

const failures = [];
const globs = Array.isArray(manifest.workspaces) ? manifest.workspaces : manifest.workspaces?.packages;
if (!Array.isArray(globs) || !globs.includes("!apps/desktop")) {
  failures.push('package.json: the workspaces.packages "!apps/desktop" exclusion is missing');
}
if (Object.keys(lockfile.workspaces ?? {}).some((path) => path === "apps/desktop" || path.startsWith("apps/desktop/"))) {
  failures.push("bun.lock: apps/desktop is a root workspace");
}
const locked = lockedPackages(lockfile);
for (const name of DESKTOP_ONLY) {
  // Match the resolved name exactly (Bun records "name@version" first), and the
  // last key segment for nested copies, so expo-desktop never matches
  // expo-desktop-metro-config.
  if (locked.some((entry) => entry.name === name || entry.key === name || entry.key.endsWith(`/${name}`))) {
    failures.push(`bun.lock: desktop-only package ${name} is in the root graph`);
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Root workspace at ${root} excludes apps/desktop (${DESKTOP_ONLY.length} desktop-only packages absent).`);
}
