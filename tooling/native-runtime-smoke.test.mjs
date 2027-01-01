// Fail-closed evidence and target selection contracts. No simulated device pass.
// SOT: tooling/native-runtime-smoke.mjs
// SOT-KEYWORDS: native runtime acceptance evidence emulator simulator tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENT_DEVICE, IOS_STARTUP_BUDGET, appBundleUrl, METRO_BUNDLE_TIMEOUT_MS, RUNTIME_TEST_BUDGET, agentEnvironment, anonymousApiReply, assertAndroidEmulator, command, keepAndroidReverse, hashMetroBundle, metroEnvironment, METRO_HEAP_MB, runtimeEnvironment, runtimeFailureDetails,
  retainAgentDiagnostics, retainAndroidFailureDiagnostics, retainIosFailureDiagnostics, selectIpad, verifyAgentArchive, verifyRuntimeEvidence,
  IOS_LAUNCH_PRIVACY_GRANTS, IOS_METRO_MAX_WORKERS, idleSimulatorServices, metroStartArgs,
} from './native-runtime-smoke.mjs';

const file = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const udid = '11111111-2222-3333-4444-555555555555';
const device = (name, overrides = {}) => ({ name, udid, isAvailable: true, ...overrides });
const screenshots = ['01-adapter.png', '02-triangle.png', '03-cube.png', '04-resumed-cube.png', '05-cold-cube.png'];
const passed = '<testsuites><testsuite tests="1" failures="0" skipped="0"><testcase name="render-lifecycle"><system-out>status: passed</system-out></testcase></testsuite></testsuites>';

test('selects an actual available iPad on the newest installed iOS runtime', () => {
  const result = selectIpad({ devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-26-5': [device('iPad (A16)')],
    'com.apple.CoreSimulator.SimRuntime.iOS-27-1': [device('iPhone 18'), device('iPad Pro 13-inch (M5)')],
    'com.apple.CoreSimulator.SimRuntime.visionOS-27-1': [device('iPad invalid platform')],
  } });
  assert.equal(result.runtime, 'com.apple.CoreSimulator.SimRuntime.iOS-27-1');
  assert.equal(result.name, 'iPad Pro 13-inch (M5)');
  assert.equal(result.udid, udid);
  assert.equal(result.kind, 'iPad simulator');
});

test('does not substitute an iPhone, unavailable iPad, or guessed target for iPad acceptance', () => {
  for (const devices of [[], [device('iPhone 18')], [device('iPad', { isAvailable: false })], [device('iPad', { udid: 'booted' })]]) {
    assert.throws(() => selectIpad({ devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-27-1': devices } }), /No available iPad/);
  }
});

test('refuses physical devices and mismatched emulator ABI before clearing application state', () => {
  assert.equal(assertAndroidEmulator('emulator-5554', '1\n', 'x86_64,x86\n').graphics, 'SwiftShader software GPU');
  for (const args of [['physical-usb-id', '1', 'x86_64'], ['emulator-5554', '0', 'x86_64'], ['emulator-5554', '1', 'arm64-v8a']]) {
    assert.throws(() => assertAndroidEmulator(...args), /CI-owned x86_64 Android emulator/);
  }
});

test('anonymous CI service exposes no account, fixture, or write operation', () => {
  assert.deepEqual(anonymousApiReply('GET', '/api/auth/get-session?disableCookieCache=true'), { status: 200, body: 'null' });
  for (const [method, path] of [['POST', '/api/auth/get-session'], ['POST', '/api/auth/sign-up/email'], ['GET', '/api/students'], ['GET', '/api/billing'], ['GET', '/']]) {
    assert.equal(anonymousApiReply(method, path).status, 503);
  }
});

test('Metro cannot inherit production application URLs, telemetry, or demo-auth mode', () => {
  const environment = runtimeEnvironment({
    PATH: '/toolchain', EXPO_PUBLIC_APP_URL: 'https://app.moyolearn.com', NEXT_PUBLIC_APP_URL: 'https://app.moyolearn.com',
    EXPO_PUBLIC_AUTH_URL: 'https://app.moyolearn.com', NEXT_PUBLIC_AUTH_URL: 'https://app.moyolearn.com',
    EXPO_PUBLIC_AUTH_MODE: 'mock', NEXT_PUBLIC_AUTH_MODE: 'mock',
    EXPO_PUBLIC_SENTRY_DSN: 'configured', EXPO_PUBLIC_SENTRY_DSN_MOBILE: 'configured',
  });
  for (const key of ['EXPO_PUBLIC_APP_URL', 'NEXT_PUBLIC_APP_URL', 'EXPO_PUBLIC_AUTH_URL', 'NEXT_PUBLIC_AUTH_URL']) {
    assert.equal(environment[key], 'http://127.0.0.1:39001');
  }
  assert.equal(environment.EXPO_PUBLIC_AUTH_MODE, 'live');
  assert.equal(environment.NEXT_PUBLIC_AUTH_MODE, 'live');
  assert.equal(environment.EXPO_NO_DOTENV, '1');
  assert.equal(environment.EXPO_NO_TELEMETRY, '1');
  assert.equal(environment.DO_NOT_TRACK, '1');
  assert.equal(environment.TURBO_TELEMETRY_DISABLED, '1');
  assert.equal(environment.NEXT_TELEMETRY_DISABLED, '1');
  assert.equal(environment.EXPO_PUBLIC_SENTRY_DSN, '');
  assert.equal(environment.EXPO_PUBLIC_SENTRY_DSN_MOBILE, '');
  assert.equal(environment.PATH, '/toolchain');
});

test('Metro keeps Node settings and resolves a real localhost listener on the IPv4 bridge', () => {
  const inherited = '--max-old-space-size=256 --dns-result-order=verbatim';
  const environment = metroEnvironment({ ...process.env, NODE_OPTIONS: inherited });
  assert.equal(environment.NODE_OPTIONS, `${inherited} --dns-result-order=ipv4first`);
  // Without an inherited limit, Metro gets room above Node's host-sized default.
  assert.equal(metroEnvironment({ PATH: '/usr/bin' }).NODE_OPTIONS,
    `--max-old-space-size=${METRO_HEAP_MB} --dns-result-order=ipv4first`);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { createServer } from 'node:http';
    const server = createServer((_request, response) => response.end('packager-status:running'));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, 'localhost', resolve);
    });
    try {
      const address = server.address();
      const response = await fetch('http://127.0.0.1:' + address.port, { signal: AbortSignal.timeout(2000) });
      console.log(JSON.stringify({ address: address.address, status: await response.text() }));
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  `], { env: environment, encoding: 'utf8', timeout: 10_000 });
  assert.equal(child.error, undefined);
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout), { address: '127.0.0.1', status: 'packager-status:running' });
});

async function localHttpServer(t, handler) {
  let requests = 0;
  const server = createServer((request, response) => { requests += 1; handler(request, response); });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); });
  return { url: `http://127.0.0.1:${server.address().port}`, requests: () => requests };
}

test('Metro preflight warms the graph the debug app requests, on loopback only', () => {
  for (const platform of ['ios', 'android']) {
    const url = new URL(appBundleUrl(platform));
    assert.equal(url.origin, 'http://127.0.0.1:8081');
    assert.equal(url.pathname, '/.expo/.virtual-metro-entry.bundle');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      platform, dev: 'true', lazy: 'true', minify: 'false', app: 'com.moyolearn.app', modulesOnly: 'false', runModule: 'true',
    });
  }
});

test('Metro streams and hashes actual binary chunks after delayed headers under the unchanged total budget', async (t) => {
  assert.equal(METRO_BUNDLE_TIMEOUT_MS, 360_000);
  const bytes = Buffer.from([0, 255, 128, 13, 10, 65, 240, 159, 152, 128]);
  const server = await localHttpServer(t, (_request, response) => {
    setTimeout(() => { response.writeHead(200); response.write(bytes.subarray(0, 3));
      setTimeout(() => response.end(bytes.subarray(3)), 80);
    }, 80);
  });
  const capture = commandLog();
  const result = await hashMetroBundle(server.url + '/bundle', { log: capture.log, timeout: 2000 });
  assert.equal(result.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(result.responseBytes, bytes.length);
  assert.equal(result.httpStatus, 200);
  assert.equal(result.timedOut, false);
  assert.ok(result.elapsedMs >= 140);
  assert.equal(server.requests(), 1);
  const events = capture.output().trim().split('\n').map((line) => JSON.parse(line.slice('[native-http] '.length)));
  assert.deepEqual(events.map((event) => event.event), ['start', 'headers', 'complete']);
});

test('Metro header stalls fail at the explicit request deadline with the causal code', async (t) => {
  const server = await localHttpServer(t, () => {});
  await assert.rejects(hashMetroBundle(server.url, { timeout: 120 }), (error) => {
    const details = runtimeFailureDetails(error);
    assert.equal(details.phase, 'fetch-metro-bundle');
    assert.equal(details.stage, 'headers');
    assert.equal(details.errorCode, 'ABORT_ERR');
    assert.equal(details.causeName, 'TimeoutError');
    assert.equal(details.timedOut, true);
    assert.ok(details.elapsedMs >= 100 && details.elapsedMs < 2000);
    return true;
  });
  assert.equal(server.requests(), 1);
});

test('Metro body progress does not reset the total deadline or replace its first abort with a socket reset', async (t) => {
  const server = await localHttpServer(t, (_request, response) => {
    let interval;
    const timer = setTimeout(() => {
      response.writeHead(200); response.write('started');
      interval = setInterval(() => response.write('progress'), 20);
    }, 120);
    response.once('close', () => { clearTimeout(timer); clearInterval(interval); });
  });
  await assert.rejects(hashMetroBundle(server.url, { timeout: 240 }), (error) => {
    const details = runtimeFailureDetails(error);
    assert.equal(details.stage, 'body');
    assert.ok(details.responseBytes > 0);
    assert.equal(details.errorCode, 'ABORT_ERR');
    assert.equal(details.causeName, 'TimeoutError');
    assert.equal(details.timedOut, true);
    assert.ok(details.elapsedMs >= 220 && details.elapsedMs < 2000);
    return true;
  });
  assert.equal(server.requests(), 1);
});

test('Metro socket loss and incomplete response bodies fail without a successful digest or retry', async (t) => {
  const server = await localHttpServer(t, (request, response) => {
    if (request.url === '/reset') request.socket.destroy();
    else { response.writeHead(200, { 'content-length': '100' }); response.write('abc'); setImmediate(() => response.destroy()); }
  });
  for (const path of ['/reset', '/truncated']) {
    await assert.rejects(hashMetroBundle(server.url + path, { timeout: 2000 }), (error) => {
      const details = runtimeFailureDetails(error);
      assert.equal(details.errorCode, 'ECONNRESET');
      assert.equal(details.timedOut, false);
      assert.equal(details.stage, path === '/reset' ? 'headers' : 'body');
      assert.equal(details.sha256, undefined);
      return true;
    });
  }
  assert.equal(server.requests(), 2);
});

test('Metro rejects HTTP errors and redirects without following or retrying them', async (t) => {
  const server = await localHttpServer(t, (request, response) => {
    response.writeHead(request.url === '/redirect' ? 302 : request.url === '/target' ? 200 : 503, { location: '/target' });
    response.end('not a bundle');
  });
  for (const [path, status] of [['/redirect', 302], ['/unavailable', 503]]) {
    await assert.rejects(hashMetroBundle(server.url + path, { timeout: 2000 }), (error) => {
      const details = runtimeFailureDetails(error);
      assert.equal(details.errorCode, 'METRO_HTTP_STATUS');
      assert.equal(details.httpStatus, status);
      assert.equal(details.timedOut, false);
      return true;
    });
  }
  assert.equal(server.requests(), 2);
});

test('failure receipts retain sanitized causal identifiers and snapshot Metro before cleanup changes its state', () => {
  const error = Object.assign(new TypeError('SECRET message', { cause: Object.assign(new Error('SECRET nested message'), { code: 'UND_ERR_HEADERS_TIMEOUT' }) }), { code: 'SECRET invalid code' });
  const metro = { exitCode: 1, signalCode: 'SIGKILL' };
  const details = runtimeFailureDetails(error, metro);
  metro.exitCode = 0; metro.signalCode = 'SIGTERM';
  assert.equal(details.causeCode, 'UND_ERR_HEADERS_TIMEOUT');
  assert.equal(details.errorCode, null);
  assert.equal(details.metroExitCode, 1);
  assert.equal(details.metroSignalCode, 'SIGKILL');
  assert.doesNotMatch(JSON.stringify(details), /SECRET|stack/);
});

test('isolates device state and gives cold boot both daemon and device startup budgets', () => {
  const environment = agentEnvironment({ AGENT_DEVICE_STATE_DIR: '/unrelated', AGENT_DEVICE_EXEC_TRACE: '0', AGENT_DEVICE_DAEMON_STARTUP_TIMEOUT_MS: '1' }, '/ci-owned/state');
  assert.equal(environment.AGENT_DEVICE_STATE_DIR, '/ci-owned/state');
  assert.equal(environment.AGENT_DEVICE_EXEC_TRACE, '1');
  assert.equal(Number(environment.AGENT_DEVICE_DAEMON_STARTUP_TIMEOUT_MS), IOS_STARTUP_BUDGET.daemonMs);
  assert.ok(IOS_STARTUP_BUDGET.processMs > IOS_STARTUP_BUDGET.daemonMs + IOS_STARTUP_BUDGET.bootMs);
  assert.ok(IOS_STARTUP_BUDGET.processMs < 15 * 60_000, 'cold startup remains bounded');
  assert.equal(RUNTIME_TEST_BUDGET.flowMs, 600_000, 'the rendering flow keeps its existing deadline');
  assert.equal(RUNTIME_TEST_BUDGET.reportingMs, 60_000);
  assert.equal(RUNTIME_TEST_BUDGET.processMs, IOS_STARTUP_BUDGET.daemonMs + RUNTIME_TEST_BUDGET.flowMs + RUNTIME_TEST_BUDGET.reportingMs);
  const harness = file('./native-runtime-smoke.mjs');
  assert.match(harness, /'--timeout', String\(RUNTIME_TEST_BUDGET.flowMs\), '--retries', '0'/);
  assert.match(harness, /phase: 'execute-render-lifecycle', timeout: RUNTIME_TEST_BUDGET.processMs/);
});

function commandLog() {
  let output = '';
  return {
    log: { write: (chunk) => { output += chunk.toString(); } },
    events: () => output.split('\n').filter((line) => line.startsWith('[native-command] ')).map((line) => JSON.parse(line.slice('[native-command] '.length))),
    output: () => output,
  };
}

test('a real child completing before its deadline records phase, timing and output', async () => {
  const capture = commandLog();
  assert.equal(await command(process.execPath, ['-e', 'console.log("ready")'], { phase: 'startup-probe', log: capture.log, timeout: 2000 }), 'ready');
  const events = capture.events();
  assert.deepEqual(events.map((event) => event.event), ['start', 'exit']);
  assert.ok(events.every((event) => event.phase === 'startup-probe' && event.timeoutMs === 2000));
  assert.ok(events[1].elapsedMs >= 0);
  assert.equal(events[1].code, 0);
  assert.equal(events[1].timedOut, false);
});

test('a harness deadline fails even when the real child handles SIGTERM and exits zero', async () => {
  const capture = commandLog();
  await assert.rejects(command(process.execPath, ['-e', `
    process.on('SIGTERM', () => process.exit(0));
    console.log('handler-ready');
    setInterval(() => {}, 1000);
  `], { phase: 'cold-boot-probe', log: capture.log, timeout: 1500 }), /cold-boot-probe exceeded its 1500ms process deadline/);
  assert.match(capture.output(), /handler-ready/);
  const events = capture.events();
  assert.deepEqual(events.map((event) => event.event), ['start', 'deadline', 'exit']);
  assert.equal(events.at(-1).code, 0);
  assert.equal(events.at(-1).timedOut, true);
});

test('an external SIGTERM remains distinguishable from the harness deadline', async () => {
  const capture = commandLog();
  await assert.rejects(command(process.execPath, ['-e', "process.kill(process.pid, 'SIGTERM')"], {
    phase: 'external-stop-probe', log: capture.log, timeout: 2000,
  }), /external-stop-probe failed \(SIGTERM\)/);
  assert.deepEqual(capture.events().map((event) => event.event), ['start', 'exit']);
  assert.equal(capture.events().at(-1).timedOut, false);
});

test('retains only documented diagnostic logs without daemon credentials or symlink escapes', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'moyo-device-diagnostics-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, 'state'); const destination = join(root, 'artifacts');
  const write = (path, contents) => { mkdirSync(join(state, path, '..'), { recursive: true }); writeFileSync(join(state, path), contents); };
  write('daemon.log', 'daemon startup timing');
  write('sessions/default/runner.log', 'xcodebuild timing');
  write('sessions/default/requests/request-1.ndjson', '{"phase":"bootstatus"}\n');
  const privateFiles = ['daemon.json', 'daemon.lock', 'auth.json', 'sessions/default/session.json', 'sessions/default/requests/token.json', 'cache/runner.log'];
  for (const path of privateFiles) write(path, 'DO NOT UPLOAD');
  symlinkSync(join(state, 'auth.json'), join(state, 'sessions/default/requests/escape.ndjson'));
  symlinkSync(join(state, 'cache'), join(state, 'sessions/foreign'));
  assert.deepEqual(await retainAgentDiagnostics(state, destination), [
    'daemon.log', 'sessions/default/requests/request-1.ndjson', 'sessions/default/runner.log',
  ]);
  for (const path of [...privateFiles, 'sessions/foreign/runner.log', 'sessions/default/requests/escape.ndjson']) assert.equal(existsSync(join(destination, path)), false);
  assert.equal(readFileSync(join(destination, 'sessions/default/runner.log'), 'utf8'), 'xcodebuild timing');
  assert.deepEqual(await retainAgentDiagnostics(join(root, 'missing'), destination), []);
});

test('Android failure diagnostics refuse unverified targets before invoking adb', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'moyo-android-target-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const target of [undefined, { kind: 'Android emulator', serial: 'physical-usb-id', abis: ['x86_64'] },
    { kind: 'Android emulator', serial: 'emulator-5554', abis: ['arm64-v8a'] }]) {
    await assert.rejects(retainAndroidFailureDiagnostics(target, join(root, 'artifacts')), /already-verified CI emulator/);
  }
  assert.equal(existsSync(join(root, 'artifacts')), false);
});

test('failed Android diagnostic collection stays bounded and still retains the other OS report', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'moyo-android-diagnostics-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin'); mkdirSync(bin);
  const calls = join(root, 'calls.jsonl');
  const adb = join(bin, 'adb');
  writeFileSync(adb, `#!${process.execPath}
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n');
    if (args.includes('logcat')) {
      process.stdout.write('crash-diagnostic\\n' + 'x'.repeat(600 * 1024));
      process.exitCode = 17;
    } else { console.log('app-exit-reason'); }
  `);
  chmodSync(adb, 0o755);
  const destination = join(root, 'artifacts');
  const result = await retainAndroidFailureDiagnostics(assertAndroidEmulator('emulator-5554', '1', 'x86_64,arm64-v8a'), destination, {
    env: { ...runtimeEnvironment(process.env), PATH: bin },
  });
  assert.deepEqual(readFileSync(calls, 'utf8').trim().split('\n').map(JSON.parse), [
    ['-s', 'emulator-5554', 'logcat', '-b', 'crash', '-d', '-v', 'threadtime', '-t', '4000'],
    ['-s', 'emulator-5554', 'shell', 'dumpsys', 'activity', 'exit-info', 'com.moyolearn.app'],
    ['-s', 'emulator-5554', 'logcat', '-b', 'main', '-d', '-v', 'threadtime', '-t', '1500',
      'ReactNativeJS:V', 'ReactNative:V', 'ReactHost:V', 'OkHttp:V', 'AndroidRuntime:V', '*:S'],
    ['-s', 'emulator-5554', 'reverse', '--list'],
    ['-s', 'emulator-5554', 'shell', "(printf 'GET /status HTTP/1.0\\r\\n\\r\\n'; sleep 5) | toybox nc -w 5 127.0.0.1 8081"],
    ['-s', 'emulator-5554', 'shell', 'getprop init.svc.adbd; ps -A -o PID,STIME,ELAPSED,NAME | grep -E "adbd|PID"; '
      + 'cat /proc/meminfo | head -6; logcat -b all -d -v threadtime | grep -iE "adbd|lmkd|lowmemorykiller|am_kill|am_low_memory" | tail -n 200'],
  ]);
  assert.deepEqual(result.files, ['android-crash.log', 'android-app-exit-info.log', 'android-react-native.log',
    'android-port-reverse.log', 'android-metro-reachability.log', 'android-adbd.log']);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0], /android-crash-buffer failed \(17\)/);
  const crash = readFileSync(join(destination, result.files[0]));
  assert.ok(crash.length < 513 * 1024);
  assert.match(crash.toString(), /crash-diagnostic/);
  assert.match(crash.toString(), /truncated at 512 KiB/);
  const exit = readFileSync(join(destination, result.files[1]), 'utf8');
  assert.match(exit, /app-exit-reason/);
  assert.match(exit, /"timeoutMs":20000/);
  assert.match(exit, /"timedOut":false/);
});

test('iOS failure diagnostics refuse an unselected simulator before invoking xcrun', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'moyo-ios-target-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const since = new Date().toISOString();
  for (const target of [undefined, { kind: 'iPhone simulator', udid }, { kind: 'iPad simulator', udid: 'booted' }]) {
    await assert.rejects(retainIosFailureDiagnostics(target, join(root, 'artifacts'), { since }), /already-selected CI iPad simulator/);
  }
  await assert.rejects(retainIosFailureDiagnostics({ kind: 'iPad simulator', udid }, join(root, 'artifacts'), { since: 'never' }), /run start time/);
  assert.equal(existsSync(join(root, 'artifacts')), false);
});

test('iOS failure diagnostics keep this run\'s app log and only this app\'s new crash reports', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'moyo-ios-diagnostics-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin'); mkdirSync(bin);
  const calls = join(root, 'calls.jsonl');
  writeFileSync(join(bin, 'xcrun'), `#!${process.execPath}
    require('node:fs').appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + '\\n');
    console.log('Moyo: dyld: Library not loaded');
  `);
  chmodSync(join(bin, 'xcrun'), 0o755);
  for (const [tool, output] of [['vm_stat', 'Pages free: 1024.'], ['ps', '4194304 98.0 node'], ['top', 'PID COMMAND MEM CMPRS\n4242 node 4096M 2048M']]) {
    writeFileSync(join(bin, tool), `#!${process.execPath}\n console.log(${JSON.stringify(output)});\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  const reports = join(root, 'reports'); mkdirSync(reports);
  const since = new Date(Date.now() - 5 * 60_000);
  writeFileSync(join(reports, 'Moyo-2026-11-25-120438.ips'), 'EXC_CRASH ' + 'x'.repeat(600 * 1024));
  writeFileSync(join(reports, 'Moyo-2026-11-24-090000.ips'), 'older run');
  writeFileSync(join(reports, 'SpringBoard-2026-11-25-120438.ips'), 'another process');
  const old = new Date(since.getTime() - 60_000);
  utimesSync(join(reports, 'Moyo-2026-11-24-090000.ips'), old, old);
  const destination = join(root, 'artifacts');
  const result = await retainIosFailureDiagnostics({ kind: 'iPad simulator', udid }, destination, {
    env: { ...runtimeEnvironment(process.env), PATH: bin }, since: since.toISOString(), reportsDir: reports,
  });
  const [args] = readFileSync(calls, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(args.slice(0, 9), ['simctl', 'spawn', udid, 'log', 'show', '--style', 'compact', '--info', '--last']);
  assert.match(args[9], /^[6-7]m$/);
  assert.deepEqual(args.slice(10), ['--predicate', 'process == "Moyo" OR eventMessage CONTAINS "com.moyolearn.app"']);
  assert.deepEqual(result, { files: ['ios-app-log.log', 'ios-host-vm-stat.log', 'ios-host-processes.log',
    'ios-host-memory-top.log', 'ios-crash-Moyo-2026-11-25-120438.ips'], warnings: [] });
  assert.match(readFileSync(join(destination, 'ios-host-memory-top.log'), 'utf8'), /CMPRS/);
  assert.match(readFileSync(join(destination, 'ios-host-vm-stat.log'), 'utf8'), /Pages free/);
  assert.match(readFileSync(join(destination, 'ios-host-processes.log'), 'utf8'), /node/);
  assert.match(readFileSync(join(destination, 'ios-app-log.log'), 'utf8'), /Library not loaded/);
  const crash = readFileSync(join(destination, 'ios-crash-Moyo-2026-11-25-120438.ips'));
  assert.ok(crash.length < 513 * 1024);
  assert.match(crash.toString(), /^EXC_CRASH/);
  assert.match(crash.toString(), /truncated at 512 KiB/);
});

test('requires actual non-skipped test cases and every execution screenshot', () => {
  assert.deepEqual(verifyRuntimeEvidence(passed, screenshots), { tests: 1, screenshots });
  for (const report of [
    '', '<testsuites/>', '<testsuites><testsuite tests="0"></testsuite></testsuites>',
    passed.replace('tests="1"', 'tests="2"'),
    passed.replace('<system-out>', '<failure/> <system-out>'),
    passed.replace('<system-out>', '<error/> <system-out>'),
    passed.replace('skipped="0"', 'skipped="1"'),
    passed.replace('<system-out>', '<skipped/> <system-out>'),
    passed.slice(0, passed.indexOf('</testcase>')),
  ]) assert.throws(() => verifyRuntimeEvidence(report, screenshots), /Runtime report/);
  assert.throws(() => verifyRuntimeEvidence(passed, screenshots.slice(0, -1)), /Missing executed-device screenshot/);
});

test('rejects altered device-tool archives before extraction or execution', () => {
  assert.equal(AGENT_DEVICE.url, `https://registry.npmjs.org/agent-device/-/agent-device-${AGENT_DEVICE.version}.tgz`);
  assert.equal(Buffer.from(AGENT_DEVICE.sha512, 'base64').length, 64);
  assert.throws(() => verifyAgentArchive(Buffer.from('a successful HTTP response is not integrity proof')), /SHA-512 pin/);
});

test('flow requires triangle presentation and new positive frame output after resume and relaunch', () => {
  const flow = file('./fixtures/native-runtime/render-lifecycle.yaml');
  assert.match(flow, /openLink: moyo:\/\/native-3d-smoke/);
  assert.match(flow, /triangle: submitted and presented at \[1-9\]/);
  assert.equal((flow.match(/visible: '\[1-9\]\[0-9\]\* fps'/g) ?? []).length, 3);
  assert.match(flow, /pressKey: Home\n- launchApp:\n    stopApp: false[\s\S]*tapOn: Stop\n- assertNotVisible: '\[0-9\]\+ fps'[\s\S]*tapOn: Cube/);
  assert.match(flow, /stopApp\n- launchApp\n- extendedWaitUntil:\n    visible: Welcome to Moyo\n    timeout: \d+\n- openLink: moyo:\/\/native-3d-smoke/);
  // Every deep link waits for the rendered front door; none races bundle load.
  assert.equal((flow.match(/- openLink:/g) ?? []).length, 2);
  assert.equal((flow.match(/visible: Welcome to Moyo\n    timeout: \d+\n- openLink:/g) ?? []).length, 2);
  assert.doesNotMatch(flow, /optional: true|retry:|mock|sign-in|sign-up/);
});

test('runtime workflows preserve existing native build gates and add blocking execution', () => {
  const android = file('../.github/workflows/android-native.yml');
  const ios = file('../.github/workflows/ios-native.yml');
  const [quest, emulator] = android.split('  mobile-runtime:');
  assert.match(quest, /:app:assembleQuestDebug --stacktrace --max-workers=1 --no-parallel -PreactNativeArchitectures=arm64-v8a/);
  assert.match(quest, /node tooling\/verify-native-compile-pools\.mjs/);
  assert.match(emulator, /:app:assembleMobileDebug --stacktrace --max-workers=1 --no-parallel -PreactNativeArchitectures=x86_64/);
  assert.match(emulator, /reactivecircus\/android-emulator-runner@[0-9a-f]{40}/);
  assert.match(emulator, /disable-animations: false/);
  assert.match(emulator, /-gpu swiftshader_indirect/);
  assert.match(emulator, /native-runtime-smoke\.mjs --platform android/);
  assert.match(ios, /generic\/platform=iOS Simulator/);
  assert.match(ios, /ARCHS=arm64 CODE_SIGNING_ALLOWED=NO build/);
  assert.match(ios, /native-runtime-smoke\.mjs --platform ios/);
  assert.doesNotMatch(`${ios}\n${android}`, /continue-on-error|native-runtime-smoke\.mjs[^\n]*\|\| true/);
  for (const [, reference] of emulator.matchAll(/uses: ([^\s]+)/g)) assert.match(reference, /@[0-9a-f]{40}$/);
  assert.match(ios, /runner\.temp }}\/moyo-ios-runtime/);
  assert.match(emulator, /if: always\(\)/);
  assert.match(emulator, /runner\.temp }}\/moyo-android-runtime/);
});

test('the Android reverse keeper records and re-adds a dropped mapping, one tick at a time', async () => {
  const calls = []; const lines = [];
  let listing = 'emulator-5554 tcp:8081 tcp:8081\nemulator-5554 tcp:39001 tcp:39001';
  let active = 0; let maxActive = 0; let failNext = false;
  const keeper = keepAndroidReverse('emulator-5554', [8081, 39001], {
    intervalMs: 5,
    log: { write: (line) => lines.push(line) },
    run: async (args) => {
      active += 1; maxActive = Math.max(maxActive, active);
      calls.push(args.join(' '));
      await new Promise((done) => setTimeout(done, 12));
      active -= 1;
      if (failNext) { failNext = false; throw new Error('adb: device offline'); }
      if (args[1] === '--list') return listing;
      if (args[1] === 'tcp:8081') listing += '\nemulator-5554 tcp:8081 tcp:8081';
      return '';
    },
  });
  await new Promise((done) => setTimeout(done, 30));
  assert.ok(!calls.some((call) => call.startsWith('reverse tcp:')), 'nothing re-added while both mappings exist');
  listing = 'emulator-5554 tcp:39001 tcp:39001';
  await new Promise((done) => setTimeout(done, 60));
  failNext = true;
  await new Promise((done) => setTimeout(done, 40));
  const stats = await keeper.stop();
  const count = calls.length;
  await new Promise((done) => setTimeout(done, 30));
  assert.equal(calls.length, count, 'no call after stop');
  assert.equal(maxActive, 1, 'ticks never overlap');
  assert.equal(calls.filter((call) => call === 'reverse tcp:8081 tcp:8081').length, 1);
  assert.ok(!calls.includes('reverse tcp:39001 tcp:39001'));
  assert.equal(stats.readded, 1);
  assert.deepEqual(stats.missing.map((entry) => entry.port), [8081]);
  assert.equal(stats.failures, 1);
  assert.equal(stats.lastError, 'adb: device offline');
  assert.ok(lines.some((line) => line.includes('"event":"missing"') && line.includes('8081')));
});

test('the iPad simulator is granted every permission the app asks for at launch', () => {
  const keys = file('../packages/app/features/permissions/permissions.types.ts')
    .match(/PERMISSION_KEYS = \[([^\]]*)\]/)[1].match(/'([a-z]+)'/g).map((key) => key.slice(1, -1));
  assert.deepEqual([...IOS_LAUNCH_PRIVACY_GRANTS].sort(), keys.sort());
});

test('Metro bundles before the iPad simulator boots and the app installs', () => {
  // On the 7 GB macOS runner a booted simulator pushes Metro into swap; the
  // bundle preflight has to finish while Metro has the host to itself.
  const source = file('./native-runtime-smoke.mjs');
  const main = source.slice(source.indexOf('async function main()'));
  const preflight = main.indexOf('await hashMetroBundle(');
  const boot = main.indexOf("phase: 'boot-ipad-simulator'");
  const install = main.indexOf("phase: 'install-native-app'");
  assert.ok(preflight > 0 && boot > 0 && install > 0);
  assert.ok(preflight < boot, 'bundle preflight must precede the simulator boot');
  assert.ok(preflight < install, 'bundle preflight must precede the app install');
});

test('the iPad XCTest runner is prepared after install and before the flow runs', () => {
  // A cold runner build inside the flow outlives the flow's first wait.
  const source = file('./native-runtime-smoke.mjs');
  const main = source.slice(source.indexOf('async function main()'));
  const install = main.indexOf("phase: 'install-native-app'");
  const prepare = main.indexOf("phase: 'prepare-ios-runner'");
  const flow = main.indexOf("phase: 'execute-render-lifecycle'");
  assert.ok(install > 0 && prepare > 0 && flow > 0);
  assert.ok(install < prepare && prepare < flow, 'runner prepare must sit between install and the flow');
  assert.match(main, /'prepare', 'ios-runner', \.\.\.deviceFlags, '--timeout'/);
});

test('every deep link in the flow answers iOS\'s "Open in" prompt on iOS only', () => {
  // The simulator holds the app behind "Open in “Moyo”?" until it is answered.
  const flow = file('./fixtures/native-runtime/render-lifecycle.yaml');
  const links = [...flow.matchAll(/^- openLink: .+$/gm)];
  assert.ok(links.length > 0);
  for (const link of links) {
    const after = flow.slice(link.index + link[0].length).split('\n').filter((line) => line && !line.trimStart().startsWith('#')).slice(0, 12).join('\n');
    // The wait comes first: a busy runner fails a tap but a wait retries it.
    // iOS asks only until the link is first allowed, so the tap is conditional.
    assert.match(after, /^- runFlow:\n {4}when:\n {6}platform: iOS\n {4}commands:\n {6}- extendedWaitUntil:\n {10}visible: 'Open\|Native 3D smoke'\n {10}timeout: \d+\n {6}- runFlow:\n {10}when:\n {12}visible: Open\n {10}commands:\n {12}- tapOn: Open$/, `no iOS prompt answer after ${link[0]}`);
  }
});

test('iOS Metro keeps one transform worker in this harness; Android and developers are unchanged', () => {
  assert.equal(IOS_METRO_MAX_WORKERS, 1);
  assert.deepEqual(metroStartArgs('ios', 8081), ['--filter', 'mobile', 'exec', 'expo', 'start', '--localhost', '--port', '8081', '--max-workers', '1']);
  assert.deepEqual(metroStartArgs('android', 8081), ['--filter', 'mobile', 'exec', 'expo', 'start', '--localhost', '--port', '8081']);
  assert.doesNotMatch(file('../apps/mobile/metro.config.js'), /maxWorkers/);
  assert.match(file('native-runtime-smoke.mjs'), /spawn\('pnpm', metroStartArgs\(values\.platform, METRO_PORT\)/);
});

test('only running simulator background apps are stopped, never SpringBoard, photos, the runner or Moyo', () => {
  const listed = [
    'PID\tStatus\tLabel',
    '101\t0\tcom.apple.chronod',
    '-\t0\tcom.apple.news.NewsToday2',
    '102\t0\tcom.apple.SpringBoard',
    '103\t0\tUIKitApplication:com.apple.mobilecal[1a2b][rb-legacy]',
    '104\t0\tUIKitApplication:com.moyolearn.app[9c]',
    '105\t0\tcom.apple.healthd',
    '106\t0\tcom.apple.assetsd',
    '107\t0\tcom.apple.photos.PhotosReliveWidget',
    '108\t0\tcom.apple.WorkflowKit.BackgroundShortcutRunner',
    '109\t0\tcom.callstack.agentdevice.runner.uitests.xctrunner',
    '110\t0\tcom.apple.PosterBoard',
  ].join('\n');
  assert.deepEqual(idleSimulatorServices(listed), [
    'com.apple.chronod', 'UIKitApplication:com.apple.mobilecal[1a2b][rb-legacy]', 'com.apple.healthd',
    'com.apple.WorkflowKit.BackgroundShortcutRunner',
  ]);
  const harness = file('native-runtime-smoke.mjs');
  assert.ok(harness.indexOf("phase: 'boot-ipad-simulator'") < harness.indexOf('stopIdleSimulatorServices(receipt.device.udid'));
  assert.ok(harness.indexOf('stopIdleSimulatorServices(receipt.device.udid') < harness.indexOf("phase: 'install-native-app'"));
});
