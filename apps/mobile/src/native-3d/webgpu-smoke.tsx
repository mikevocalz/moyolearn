/**
 * The native WebGPU smoke harness — ADR-111's evidence surface.
 *
 * Before Natalie is asked to render on a device, three cheaper questions have
 * to be answered on that device, in this order, because each one makes the next
 * one meaningful:
 *
 *   1. Does Dawn come up at all? (`navigator.gpu.requestAdapter()` returns an
 *      adapter, and that adapter is not the software fallback.)
 *   2. Can a raw WGSL pipeline draw and present? (the docs' hello-triangle —
 *      no three.js, so a failure here is Dawn's, not three's.)
 *   3. Can three's WebGPURenderer drive that same surface every frame? (the
 *      example `Cube.tsx` pattern, with a measured frame rate.)
 *
 * Splitting them matters. A black screen from the full avatar could be Dawn,
 * the surface, the renderer lifecycle, the glTF, or a shader that Dawn refused
 * to compile — five candidates and no way to tell them apart on a phone at
 * 3 a.m. Each step here fails independently and says which one it was.
 *
 * ── HOW THIS SURFACE STAYS OFF THE DEMO PATH ────────────────────────────────
 *
 * `react-native-webgpu` installs its JSI bindings and assigns `navigator.gpu`
 * as a SIDE EFFECT OF BEING IMPORTED. So it is imported here, in a module that
 * only the deep-linked smoke route pulls in, and that route imports this file
 * lazily. Nothing on the learner path reaches it, so nothing on the learner
 * path installs WebGPU.
 *
 * ── THE THREE RULES THIS FILE EXISTS TO PROVE ───────────────────────────────
 *
 *  - `await renderer.init()` before the first render. Not `renderer.init()`
 *    fire-and-forget as the upstream example writes it: the first frame then
 *    races device creation, and on a cold pipeline cache that race is lost
 *    often enough to look like "WebGPU doesn't work on this phone".
 *  - `context.present()` after every frame. Three draws into the surface; the
 *    surface is not shown until it is presented. Omitting it renders a
 *    permanently black view with a perfectly healthy frame loop behind it.
 *  - `disposeWebGPURenderer` on GENUINE unmount only (wcandillon#445): three's
 *    internal rAF callback roots the whole renderer graph, and
 *    `setAnimationLoop(null)` alone does not drop it.
 *
 * SOT: docs/decisions/adr-111-native-3d-runtime.md; qa/walkthroughs/NATIVE-3D-SMOKE-2026-09-03.md
 * SOT-KEYWORDS: webgpu dawn smoke triangle cube three renderer present fps native-3d adr-111
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, PixelRatio, View } from 'react-native';
import { Canvas, type CanvasRef, type NativeCanvas } from 'react-native-webgpu';
import * as THREE from 'three/webgpu';
import { SafeArea, buttonLook } from '@acme/app/components';
import { Button } from '@nyc-tron/ui/components/Button';
import { Text } from '@acme/ui/html';

/**
 * True once the probe's box has a real size. `getContext('webgpu')` measures
 * the canvas view synchronously, and a probe that draws before its first
 * layout gets a 0-size surface: the triangle then reports "presented at 0x0"
 * and the cube divides by a zero height. Each probe waits for this first.
 */
/**
 * Progress lines for the device check, console only (never on screen, so the
 * flow still asserts exactly what it did). The check prints the Metro log on
 * failure; run 51756117868 timed out on the triangle with no result line at
 * all, so these say which await it was still in.
 */
function trace(step: string) {
  console.info(`[native-3d-smoke] ${step}`);
}

function useLaidOut() {
  const [laidOut, setLaidOut] = useState(false);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    trace(`layout ${width}x${height}`);
    if (width > 0 && height > 0) setLaidOut(true);
  }, []);
  return { laidOut, onLayout };
}

/** Which probe is mounted. Exactly one at a time — one surface, one owner. */
type Probe = 'none' | 'triangle' | 'cube';

interface AdapterReport {
  ok: boolean;
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  fallback: boolean;
}

const TRIANGLE_VERT_WGSL = `@vertex
fn main(@builtin(vertex_index) VertexIndex : u32) -> @builtin(position) vec4f {
  var pos = array<vec2f, 3>(vec2(0.0, 0.5), vec2(-0.5, -0.5), vec2(0.5, -0.5));
  return vec4f(pos[VertexIndex], 0.0, 1.0);
}`;

const TRIANGLE_FRAG_WGSL = `@fragment
fn main() -> @location(0) vec4f {
  return vec4(1.0, 0.0, 0.0, 1.0);
}`;


/**
 * A frame-rate counter that reports once a second and allocates nothing per
 * frame. Deliberately a closure over two numbers rather than an array of
 * timestamps: the thing being measured is a frame budget, and a measurement
 * that allocates inside the loop changes the number it is reporting.
 */
function createFpsMeter(report: (fps: number) => void) {
  let frames = 0;
  let windowStartMs = 0;
  return (nowMs: number) => {
    if (windowStartMs === 0) windowStartMs = nowMs;
    frames += 1;
    const elapsed = nowMs - windowStartMs;
    if (elapsed >= 1000) {
      report(Math.round((frames * 1000) / elapsed));
      frames = 0;
      windowStartMs = nowMs;
    }
  };
}

/**
 * Step 1 — raw Dawn. No three.js in the failure surface, so a red triangle on
 * blue means the adapter, the device, the surface, the WGSL compiler and
 * `present()` all work, and anything that breaks later is three's.
 */
function TriangleProbe({ onResult }: { onResult: (line: string) => void }) {
  const ref = useRef<CanvasRef>(null);
  const { laidOut, onLayout } = useLaidOut();
  const rendered = useRef(false);
  if (!rendered.current) {
    rendered.current = true;
    trace('triangle: first render');
  }

  useEffect(() => {
    trace(`triangle: mounted, laid out ${laidOut}`);
    if (!laidOut) return;
    let cancelled = false;
    (async () => {
      try {
        trace('triangle: requesting adapter');
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('requestAdapter() returned null');
        trace('triangle: requesting device');
        const device = await adapter.requestDevice();
        trace('triangle: device ready');
        const format = navigator.gpu.getPreferredCanvasFormat();
        const canvasRef = ref.current;
        if (!canvasRef) throw new Error('canvas ref was empty after mount');
        const context = canvasRef.getContext('webgpu');
        if (!context) throw new Error('getContext("webgpu") returned null');
        if (cancelled) return;

        // The surface is created at layout size; the drawing buffer has to be
        // scaled to physical pixels or the triangle renders soft and the number
        // this harness reports would not be the number the avatar will see.
        //
        // Reached through `getNativeSurface()` rather than `context.canvas`.
        // They are the same native object — both are looked up by `contextId`
        // in the native registry — but `@webgpu/types` declares `.canvas` as
        // the DOM union (`HTMLCanvasElement | OffscreenCanvas`), which this is
        // not, so reading it needs a double cast through `unknown`. The typed
        // accessor is the same write with none of that.
        const surface: NativeCanvas = canvasRef.getNativeSurface();
        surface.width = surface.clientWidth * PixelRatio.get();
        surface.height = surface.clientHeight * PixelRatio.get();

        context.configure({ device, format, alphaMode: 'premultiplied' });
        trace(`triangle: configured ${surface.width}x${surface.height}`);

        const pipeline = device.createRenderPipeline({
          layout: 'auto',
          vertex: {
            module: device.createShaderModule({ code: TRIANGLE_VERT_WGSL }),
            entryPoint: 'main',
          },
          fragment: {
            module: device.createShaderModule({ code: TRIANGLE_FRAG_WGSL }),
            entryPoint: 'main',
            targets: [{ format }],
          },
          primitive: { topology: 'triangle-list' },
        });

        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: context.getCurrentTexture().createView(),
              clearValue: [0, 0, 0, 0],
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        });
        pass.setPipeline(pipeline);
        pass.draw(3);
        pass.end();
        device.queue.submit([encoder.finish()]);
        trace('triangle: submitted');
        context.present();

        onResult(`triangle: submitted and presented at ${surface.width}x${surface.height}`);
      } catch (error) {
        onResult(`triangle FAILED: ${error instanceof Error ? error.message : String(error)}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onResult, laidOut]);

  return (
    <View className="flex-1" onLayout={onLayout}>
      <View className="flex-1 bg-primary" />
      <Canvas ref={ref} style={{ position: 'absolute', inset: 0 }} />
    </View>
  );
}

/**
 * Step 2 — three's WebGPURenderer over the same surface, every frame, with the
 * frame rate measured. This is the exact lifecycle the avatar stage will use,
 * with a box standing in for a head.
 */
function CubeProbe({ onResult }: { onResult: (line: string) => void }) {
  const ref = useRef<CanvasRef>(null);
  const [fps, setFps] = useState<number | null>(null);
  const { laidOut, onLayout } = useLaidOut();

  useEffect(() => {
    if (!laidOut) return;
    const context = ref.current?.getContext('webgpu');
    if (!context) {
      onResult('cube FAILED: getContext("webgpu") returned null');
      return;
    }

    const { width, height } = context.canvas;
    const camera = new THREE.PerspectiveCamera(70, width / height, 0.01, 10);
    camera.position.z = 1;

    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const material = new THREE.MeshNormalMaterial();
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    const renderer = new THREE.WebGPURenderer({
      antialias: true,
      canvas: context.canvas,
      context,
    });

    const measure = createFpsMeter(setFps);
    let disposed = false;

    (async () => {
      try {
        // Awaited, unlike the upstream example. The first render must not race
        // device creation — see the header block.
        await renderer.init();
        if (disposed) return;
        onResult('cube: renderer.init() resolved');
        renderer.setAnimationLoop((time: number) => {
          mesh.rotation.x = time / 2000;
          mesh.rotation.y = time / 1000;
          renderer.render(scene, camera);
          context.present();
          measure(time);
        });
      } catch (error) {
        onResult(`cube FAILED: ${error instanceof Error ? error.message : String(error)}`);
      }
    })();

    return () => {
      // Genuine unmount. `setAnimationLoop(null)` alone leaves three's internal
      // rAF callback rooting the entire renderer graph (wcandillon#445), so the
      // dispose has to run too.
      disposed = true;
      renderer.setAnimationLoop(null);
      // Before the dispose: destroying the device first leaves the native
      // view's later surface release walking a dead one, which is a SIGSEGV
      // rather than an error. Same fix, same reasoning as the avatar stage —
      // see `tutor-avatar-3d.native.tsx`'s teardown.
      context.unconfigure();
      renderer.dispose();
      geometry.dispose();
      material.dispose();
    };
  }, [onResult, laidOut]);

  return (
    <View className="flex-1" onLayout={onLayout}>
      <Canvas ref={ref} style={{ flex: 1 }} />
      <View className="absolute left-group top-group">
        <Text variant="data" tone="inverse">
          {fps === null ? 'measuring…' : `${fps} fps`}
        </Text>
      </View>
    </View>
  );
}

export function WebGpuSmoke() {
  const [probe, setProbe] = useState<Probe>('none');
  const [adapter, setAdapter] = useState<AdapterReport | null>(null);
  const [log, setLog] = useState<readonly string[]>([]);

  // While a probe is selected, a console heartbeat shows whether the JS
  // thread is still running. On the iPad check the triangle logged nothing
  // after its tap (run 51773366281): this tells a frozen JS thread from a
  // tap that never reached the button.
  useEffect(() => {
    trace(`probe: ${probe}`);
    if (probe === 'none') return;
    let beats = 0;
    const timer = setInterval(() => {
      beats += 1;
      trace(`heartbeat ${probe} ${beats * 2}s`);
    }, 2000);
    return () => clearInterval(timer);
  }, [probe]);

  const select = useCallback((next: Probe) => {
    trace(`tap: ${next}`);
    setProbe(next);
  }, []);

  // Where the buttons are in the window, against the point the device tool
  // taps (it tapped (81,156) on the iPad and onPress never ran), and whether
  // the touch reaches the row at all or is cancelled on its way to the press.
  const buttonRow = useRef<View>(null);
  const traceButtonRow = useCallback(() => {
    buttonRow.current?.measureInWindow((x, y, width, height) => {
      trace(`buttons at ${Math.round(x)},${Math.round(y)} ${Math.round(width)}x${Math.round(height)}`);
    });
  }, []);

  const append = useCallback((line: string) => {
    // Also to the console, so a device check that times out on a line still
    // finds it in the Metro log (the device tool lists only part of the screen).
    console.info(`[native-3d-smoke] ${line}`);
    setLog((previous) => [...previous, line]);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const found = await navigator.gpu.requestAdapter();
        if (cancelled) return;
        if (!found) {
          setAdapter({
            ok: false,
            vendor: '',
            architecture: '',
            device: '',
            description: 'requestAdapter() returned null',
            fallback: false,
          });
          return;
        }
        const info = found.info;
        setAdapter({
          ok: true,
          vendor: info.vendor,
          architecture: info.architecture,
          device: info.device,
          description: info.description,
          // A fallback adapter is Dawn's software rasteriser. It "works" and it
          // will never hold a frame budget, so it is reported as loudly as a
          // failure rather than quietly passing the smoke.
          fallback: Boolean(info.isFallbackAdapter),
        });
      } catch (error) {
        if (cancelled) return;
        setAdapter({
          ok: false,
          vendor: '',
          architecture: '',
          device: '',
          description: error instanceof Error ? error.message : String(error),
          fallback: false,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <SafeArea edges={['top', 'bottom']} className="flex-1 bg-surface">
      <View
        className="gap-stack p-group"
        onTouchStart={(event) => {
          const { pageX, pageY } = event.nativeEvent;
          trace(`screen touch ${Math.round(pageX)},${Math.round(pageY)}`);
        }}
      >
        <Text variant="heading">Native 3D smoke</Text>
        <Text variant="data" tone={adapter?.ok && !adapter.fallback ? 'default' : 'danger'}>
          {adapter === null
            ? 'adapter: probing…'
            : adapter.ok
              ? `adapter: ${adapter.vendor} ${adapter.architecture} ${adapter.device} ${adapter.description}${adapter.fallback ? ' [SOFTWARE FALLBACK]' : ''}`
              : `adapter FAILED: ${adapter.description}`}
        </Text>
        <View
          ref={buttonRow}
          className="flex-row gap-group"
          onLayout={traceButtonRow}
          onTouchStart={(event) => {
            const { pageX, pageY } = event.nativeEvent;
            trace(`touch start ${Math.round(pageX)},${Math.round(pageY)}`);
          }}
          onTouchEnd={() => trace('touch end')}
          onTouchCancel={() => trace('touch cancel')}
        >
          <Button
            {...buttonLook()}
            title="Triangle"
            onPressIn={() => trace('press in: triangle')}
            onPressOut={() => trace('press out: triangle')}
            onPress={() => select('triangle')}
          />
          <Button {...buttonLook()} title="Cube" onPress={() => select('cube')} />
          <Button {...buttonLook()} title="Stop" onPress={() => select('none')} />
        </View>
        {log.map((line) => (
          <Text key={line} variant="caption" tone="muted">
            {line}
          </Text>
        ))}
      </View>
      {/*
        Keyed remount per probe, and only one mounted at a time. Two live
        surfaces would each claim a Dawn swapchain, which is exactly the
        condition issue #445 makes unrecoverable.
      */}
      <View className="flex-1">
        {probe === 'triangle' ? <TriangleProbe key="triangle" onResult={append} /> : null}
        {probe === 'cube' ? <CubeProbe key="cube" onResult={append} /> : null}
      </View>
    </SafeArea>
  );
}
