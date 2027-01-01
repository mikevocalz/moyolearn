#!/usr/bin/env node
// Generates apps/mobile/ios from config and moves it to SwiftPM.
//
// Nitro 1.0 is SwiftPM-only on Apple, so the iOS app no longer resolves native
// code through CocoaPods. ios/ is not committed: `expo prebuild` writes it from
// app.config.ts (CNG), then React Native's `react-native spm add --deintegrate`
// strips CocoaPods and wires the autolinked SwiftPM packages into Moyo.xcodeproj.
//
// Expo modules that mix Swift and Objective-C link as prebuilt XCFrameworks.
// Build them first with tooling/expo-prebuilds/build.sh and pass the output
// directory as EXPO_PRECOMPILED_MODULES_PATH.
//
// Usage: EXPO_PRECOMPILED_MODULES_PATH=<dir> node tooling/ios-spm.mjs
// SOT-KEYWORDS: ios swiftpm spm nitro v1 expo prebuild cng xcodeproj deintegrate
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mobile = join(root, 'apps/mobile');

const precompiled = process.env.EXPO_PRECOMPILED_MODULES_PATH;
if (!precompiled || !existsSync(join(precompiled, 'expo-modules-core'))) {
  console.error(
    'EXPO_PRECOMPILED_MODULES_PATH must point at the output of tooling/expo-prebuilds/build.sh.',
  );
  process.exit(1);
}

function run(cmd, args, cwd) {
  console.log(`$ ${cmd} ${args.join(' ')}  (in ${cwd})`);
  const result = spawnSync(cmd, args, { cwd, stdio: 'inherit', env: process.env });
  if (result.status !== 0) {
    console.error(`${cmd} exited with ${result.status ?? result.signal}`);
    process.exit(result.status ?? 1);
  }
}

// The visionOS plugin in @reactvision/react-viro rewrites metro.config.js on every
// prebuild. That file is source, so put it back byte for byte.
const metroPath = join(mobile, 'metro.config.js');
const metro = readFileSync(metroPath);
try {
  run('npx', ['expo', 'prebuild', '--platform', 'ios', '--clean', '--no-install'], mobile);
} finally {
  writeFileSync(metroPath, metro);
}

// Keep the installed ExpoImage SPM config in lockstep with the paired XCFramework
// build. The current libdav1d dynamic dependency is missing from Moyo.app at
// launch; use libavif's default libaom codec until Expo ships a paired artifact.
const expoImageSpmConfig = join(root, 'node_modules/expo-image/spm.config.json');
if (existsSync(expoImageSpmConfig)) {
  run('node', [join(root, 'tooling/patch-expo-image-avif-dependency.mjs'), expoImageSpmConfig], root);
}

// react-native-executorch's Package.swift (patches/react-native-executorch@*.patch)
// links binaries CocoaPods used to fetch or pass through OTHER_LDFLAGS. Put them
// where the manifest reads them. See the comment at the top of that manifest.
// ExecutorchLib.xcframework and the backend xcframeworks are downloaded by the
// package's own postinstall, which the root package.json trusts.
const executorch = join(root, 'node_modules/react-native-executorch/third-party/ios');
if (existsSync(executorch)) {
  const opencv = join(executorch, 'opencv2.xcframework');
  if (!existsSync(join(opencv, 'Info.plist'))) {
    // The `opencv-rne` pod the podspec depends on (~> 4.11.0); its only release.
    const checkout = join(root, '.cache/opencv-rne-4.11.0');
    if (!existsSync(join(checkout, 'opencv2.xcframework/Info.plist'))) {
      rmSync(checkout, { recursive: true, force: true });
      run('git', ['clone', '--quiet', '--depth', '1', '--branch', '4.11.0',
        'https://github.com/software-mansion-labs/opencv-rne.git', checkout], root);
    }
    // The pod ships static frameworks (macOS-style deep bundles whose Versions/
    // symlinks git stored as directories). CocoaPods only linked them. A framework
    // binary target is embedded instead, and Xcode 27.1 fails embedding a static
    // one ("Injecting stub binary into codeless framework", then an empty lipo).
    // Repackage each slice as a static-library XCFramework, which SwiftPM links
    // and never embeds. Headers keep the <opencv2/...> include path.
    const staging = join(root, '.cache/opencv2-library');
    rmSync(staging, { recursive: true, force: true });
    const args = ['-create-xcframework'];
    const source = join(checkout, 'opencv2.xcframework');
    for (const slice of readdirSync(source)) {
      const framework = join(source, slice, 'opencv2.framework');
      if (!existsSync(join(framework, 'opencv2'))) continue;
      const out = join(staging, slice);
      mkdirSync(join(out, 'include'), { recursive: true });
      cpSync(join(framework, 'opencv2'), join(out, 'libopencv2.a'));
      cpSync(join(framework, 'Headers'), join(out, 'include', 'opencv2'), { recursive: true });
      args.push('-library', join(out, 'libopencv2.a'), '-headers', join(out, 'include'));
    }
    run('xcodebuild', [...args, '-output', opencv], root);
  }
  // Per-SDK archives the podspec passes through OTHER_LDFLAGS: the thread pool
  // (pthreadpool + cpuinfo in one archive since 1.0) and the backend archives it
  // force-loads, because each backend registers itself from a static constructor.
  // The manifest links them from spm-libs/$(PLATFORM_NAME). All of them come from
  // the package's postinstall download (scripts/download-libs.js).
  const layout = {
    iphoneos: { threadpool: 'libs/executorch/libthreadpool_ios.a', slice: 'ios-arm64' },
    iphonesimulator: { threadpool: 'libs/executorch/libthreadpool_simulator.a', slice: 'ios-arm64-simulator' },
  };
  for (const [sdk, { threadpool, slice }] of Object.entries(layout)) {
    const dir = join(executorch, 'spm-libs', sdk);
    mkdirSync(dir, { recursive: true });
    const sources = {
      'libthreadpool.a': threadpool,
      'libXnnpackBackend.a': `XnnpackBackend.xcframework/${slice}/libXnnpackBackend.a`,
      'libCoreMLBackend.a': `CoreMLBackend.xcframework/${slice}/libCoreMLBackend.a`,
    };
    for (const [name, source] of Object.entries(sources)) {
      if (!existsSync(join(executorch, source))) {
        console.error(`react-native-executorch: ${source} is missing; run its postinstall (bun pm trust react-native-executorch).`);
        process.exit(1);
      }
      cpSync(join(executorch, source), join(dir, name));
    }
  }
}

// react-native-audio-api 1.x ships its own Package.swift, which resolves FFmpeg and
// the Ogg/Opus/Vorbis libraries as checksummed binary targets (rn-audio-libs
// release) instead of the podspec's prepare_command download, and reads
// `enableFFmpeg` from apps/mobile/package.json. Nothing to stage here.

// The Expo plugin only warns when a precompiled module comes from a different place
// than ExpoModulesCore. The build still succeeds, and dyld then stops the app at
// launch on the first symbol the two builds disagree on. Treat the warning as fatal.
console.log(`$ npx react-native spm add --deintegrate --yes  (in ${mobile})`);
const spmAdd = spawnSync('npx', ['react-native', 'spm', 'add', '--deintegrate', '--yes'], {
  cwd: mobile, env: process.env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
  stdio: ['inherit', 'pipe', 'pipe'],
});
process.stdout.write(spmAdd.stdout ?? '');
process.stderr.write(spmAdd.stderr ?? '');
if (spmAdd.status !== 0) {
  console.error(`npx exited with ${spmAdd.status ?? spmAdd.signal}`);
  process.exit(spmAdd.status ?? 1);
}
const mixedPrebuilds = `${spmAdd.stdout}\n${spmAdd.stderr}`.split('\n')
  .filter((line) => /\[expo-spm-plugin\] WARNING: .* but ExpoModulesCore comes from /.test(line));
if (mixedPrebuilds.length > 0) {
  console.error('Precompiled Expo modules must come from the same build as ExpoModulesCore.');
  console.error('Add the package to PACKAGES in tooling/expo-prebuilds/build.sh.');
  process.exit(1);
}

// Verify the paired ExpoImage binary no longer has an unembedded libdav1d load
// command. A successful link is not sufficient: the previous app built and then
// dyld terminated it at launch because this framework was absent from Moyo.app.
const precompiledRoot = process.env.EXPO_PRECOMPILED_MODULES_PATH
  ?? join(mobile, 'ios/build/xcframeworks');
const walkFiles = (directory) => {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return walkFiles(path);
    const isExpoImage = entry.isFile() && entry.name === 'ExpoImage' && path.includes('ExpoImage.framework');
    const isLibavif = entry.isFile() && entry.name === 'libavif' && path.includes('libavif.framework');
    return isExpoImage || isLibavif ? [path] : [];
  });
};
const expoImageBinaries = walkFiles(precompiledRoot);
if (expoImageBinaries.length === 0) {
  console.error(`ExpoImage precompiled binaries were not found under ${precompiledRoot}`);
  process.exit(1);
}
for (const binary of expoImageBinaries) {
  const linked = spawnSync('otool', ['-L', binary], { encoding: 'utf8' });
  if (linked.status !== 0) {
    console.error(`otool failed for ${binary}: ${linked.stderr}`);
    process.exit(linked.status ?? 1);
  }
  if (linked.stdout.includes('libdav1d.framework/libdav1d')) {
    console.error(`ExpoImage/libavif still links missing libdav1d.framework: ${binary}`);
    process.exit(1);
  }
}

// `react-native spm add` links only the app's direct dependencies. CocoaPods went
// through Expo's autolinking, which also finds native packages that workspace
// packages (packages/app, packages/ui) depend on. A package found there but not
// here builds fine and then throws "native module could not be found" at launch,
// so fail now and name it. The fix is a direct dependency in apps/mobile.
const expoLinked = spawnSync(
  'node',
  [join(root, 'node_modules/expo-modules-autolinking/bin/expo-modules-autolinking.js'), 'react-native-config', '--platform', 'ios', '--json'],
  { cwd: mobile, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);
if (expoLinked.status !== 0) {
  console.error(expoLinked.stderr);
  process.exit(expoLinked.status ?? 1);
}
const spmLinked = JSON.parse(
  readFileSync(join(mobile, 'ios/build/generated/autolinking/autolinking.json'), 'utf8'),
).dependencies;
const missing = Object.entries(JSON.parse(expoLinked.stdout).dependencies)
  .filter(([name, dep]) => dep.platforms?.ios && !spmLinked[name])
  .map(([name]) => name);
if (missing.length > 0) {
  console.error(`Not linked into the SwiftPM app (add to apps/mobile/package.json): ${missing.join(', ')}`);
  process.exit(1);
}

// CocoaPods defined RCT_NEW_ARCH_ENABLED for every pod; SwiftPM defines nothing.
// A package whose sources guard their Fabric code with it and whose manifest does
// not define it compiles that code out: its component views register a provider
// with a null constructor and the app dies on the first render
// (EXC_BAD_ACCESS at 0x0 in ComponentDescriptorRegistry::add).
const guardsNewArch = (dir) =>
  spawnSync('grep', ['-rlq', 'RCT_NEW_ARCH_ENABLED', ...['ios', 'apple', 'cpp', 'common'].map((d) => join(dir, d)).filter(existsSync)]).status === 0;
const undefinedNewArch = Object.keys(spmLinked).filter((name) => {
  const dir = join(root, 'node_modules', name);
  const manifest = join(dir, 'Package.swift');
  return existsSync(manifest) && guardsNewArch(dir) && !readFileSync(manifest, 'utf8').includes('RCT_NEW_ARCH_ENABLED');
});
if (undefinedNewArch.length > 0) {
  console.error(`Package.swift must define RCT_NEW_ARCH_ENABLED: ${undefinedNewArch.join(', ')}`);
  process.exit(1);
}

// What is left of the Podfile after deintegration installs nothing.
for (const leftover of ['Podfile', 'Podfile.lock', 'Podfile.properties.json', 'Pods']) {
  rmSync(join(mobile, 'ios', leftover), { recursive: true, force: true });
}
