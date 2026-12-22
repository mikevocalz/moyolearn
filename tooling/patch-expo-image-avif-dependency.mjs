#!/usr/bin/env node
/**
 * Expo Image's SDK 58 SPM prebuild links libdav1d dynamically from the
 * ExpoImage.framework binary, but the current prebuild artifact pipeline does
 * not embed libdav1d.framework into Moyo.app. Keep AVIF support and use the
 * upstream libavif default (libaom) implementation until Expo's paired
 * framework pipeline publishes and embeds libdav1d correctly.
 *
 * Applied to both the pinned Expo source before XCFramework prebuild and the
 * installed expo-image package before react-native spm add. Fails closed if
 * the upstream config shape changes unexpectedly.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const path = process.argv[2];
if (!path) {
  console.error('Usage: patch-expo-image-avif-dependency.mjs <spm.config.json>');
  process.exit(2);
}

const config = JSON.parse(readFileSync(path, 'utf8'));
const product = config.products?.find((item) => item.name === 'ExpoImage');
if (!product || !Array.isArray(product.spmPackages) || !Array.isArray(product.targets)) {
  throw new Error(`Unexpected ExpoImage SPM config shape: ${path}`);
}

const libavif = product.spmPackages.find((item) => item.productName === 'libavif');
if (!libavif) throw new Error(`ExpoImage SPM config is missing libavif: ${path}`);

const beforeCount = product.spmPackages.length;
product.spmPackages = product.spmPackages.filter((item) => item.productName !== 'libdav1d');
const removedPackage = product.spmPackages.length !== beforeCount;

if (libavif.manifestPatches?.some((patch) =>
  String(patch.find).includes('libdav1d') || String(patch.replace).includes('libdav1d')
)) {
  delete libavif.manifestPatches;
}

let removedTargetDependency = false;
for (const target of product.targets) {
  if (!Array.isArray(target.dependencies)) continue;
  const next = target.dependencies.filter((dependency) => dependency !== 'libdav1d');
  removedTargetDependency ||= next.length !== target.dependencies.length;
  target.dependencies = next;
}

const remaining = JSON.stringify(product);
if (remaining.includes('libdav1d')) {
  throw new Error(`libdav1d reference remains in ExpoImage SPM config: ${path}`);
}
if (removedPackage || removedTargetDependency) {
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`Patched ExpoImage SPM config to use libavif's default libaom codec: ${path}`);
} else {
  console.log(`ExpoImage SPM config already uses the libaom fallback: ${path}`);
}
