/**
 * Natalie, rendered — the native WebGPU stage behind ADR-111's flag.
 *
 * This is the third step of the smoke ladder in `apps/mobile/src/native-3d/
 * webgpu-smoke.tsx`, promoted from a rotating cube to the real body: same Dawn
 * surface, same `WebGPURenderer`, same three rules (await `init()`, `present()`
 * every frame, dispose only on a genuine unmount). What is new here is the
 * body, the framing, and the loop's OWN visibility gate.
 *
 * FIVE THINGS THIS FILE IS BUILT AROUND, each of them a bug if reversed:
 *
 *  1. `react-native-webgpu` installs its JSI bindings and assigns
 *     `navigator.gpu` AS A SIDE EFFECT OF IMPORT. So this module is only ever
 *     reached through `React.lazy` from `tutor-avatar.tsx`, behind the flag. A
 *     learner on the 2D path must never pay for it, and on a binary that
 *     predates the native module it would throw at boot.
 *  2. THE LOOP STOPS ITSELF. `react-freeze` suspends re-renders, not effects —
 *     measured on this repo, a frozen face bus went on sampling ~130x/s. A
 *     frozen 3D pane would go on rendering at 60fps into a surface nobody can
 *     see. `active` is that switch, and it is the battery fix.
 *  3. IT NEVER UNMOUNTS ON A PANE TOGGLE. ADR-111's mount-site rule: hiding her
 *     freezes, it does not tear down. Disposal here is genuine unmount only —
 *     leaving the session — because rebuilding the renderer and re-parsing a
 *     14 MB glTF on a fold is exactly the stutter the rule exists to prevent.
 *  4. THE MOUTH IS AN INPUT, NOT A FETCH. `sampleMouth` is called with the
 *     audio clock's now; the audio queue stays where it is, outside React, and
 *     this stage only ever READS it. Nothing here can affect her voice.
 *  5. A FAILURE IS 2D, NOT AN ERROR. Every path that cannot produce a frame
 *     calls `onUnavailable` and renders nothing, so `tutor-stage.ts` demotes to
 *     the 2D mark. A child is never shown a renderer's bad day.
 *
 * SOT: docs/decisions/adr-111-native-3d-runtime.md · packages/avatar/src/presence/humano.ts
 *      apps/mobile/src/native-3d/webgpu-smoke.tsx · qa/walkthroughs/NATIVE-3D-SMOKE-2026-09-03.md
 * SOT-KEYWORDS: natalie native 3d webgpu three stage gltf presence flag dispose freeze mobile
 */
import { useEffect, useRef } from 'react';
import { Image, PixelRatio, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Canvas,
  GPUDeviceProvider,
  useMainDevice,
  type CanvasRef,
  type NativeCanvas,
  type RNCanvasContext,
} from 'react-native-webgpu';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EmotionState, type EmotionCategory, type PreparedMotionSequence, type Shape } from '@acme/avatar';
import {
  createHumanoPresence,
  dropInertVertexColors,
  frameBody,
  type HumanoPresence,
} from '@acme/avatar/body';
// The lens and the light are shared with the web stage — see `natalie-rig.ts`.
import { CAMERA_FOV, CAMERA_TRUCK_X_M, HARDWARE_COLUMN_MIN_DP, addRig } from './natalie-rig';
import type { TutorCues } from './tutor-cues';

/*
  ONE MISSING DOM GLOBAL, AND IT IS NOT OPTIONAL.

  three's `FileLoader` wraps every fetch whose body is a `ReadableStream` in a
  progress-reporting stream, and constructs `new ProgressEvent('progress', …)`
  on EVERY chunk — unguarded, whether or not anyone passed an `onProgress`.
  Hermes has no `ProgressEvent`, so the read loop throws on the first chunk,
  the stream yields a non-ArrayBuffer, and `GLTFLoader` reports it as
  `JSON Parse error: Unexpected character: o` — the 'o' of "[object …]".
  Measured on the Duo; it is the first thing this stage hit on real hardware.

  three only ever uses the object as a data carrier, so a plain class with the
  four fields is a complete substitute. Installed at module scope, which this
  module already owns: it is lazy-imported behind the flag, so nothing on the
  2D path gains a global it did not have.
*/
if (typeof (globalThis as { ProgressEvent?: unknown }).ProgressEvent === 'undefined') {
  (globalThis as { ProgressEvent?: unknown }).ProgressEvent = class {
    readonly type: string;
    readonly lengthComputable: boolean;
    readonly loaded: number;
    readonly total: number;
    constructor(
      type: string,
      init: { lengthComputable?: boolean; loaded?: number; total?: number } = {}
    ) {
      this.type = type;
      this.lengthComputable = init.lengthComputable ?? false;
      this.loaded = init.loaded ?? 0;
      this.total = init.total ?? 0;
    }
  };
}

/*
  THE ASSET IS A SPLIT `.gltf`, AND IT HAS TO BE.

  Hermes has no `new Blob([ArrayBuffer])`, which is how `GLTFLoader` hands an
  embedded texture to the decoder — so a `.glb` with images in its buffer views
  loads everywhere except a device. `packages/avatar/src/assets.ts` encodes that
  as the ".glb rule" and `react-native-webgpu`'s own Retargeting example hits the
  same wall. `natalie-phone/` is `humano-marketing-source.glb` resized to 1024,
  deduped, pruned and copied out to `.gltf` + `.bin` + eight external images.

  `require` + `Image.resolveAssetSource` is the DEV path. A release build
  flattens assets and rewrites relative paths, so the sibling `.bin` can no
  longer be found from the `.gltf`; the demo path is `assets.ts`'s manifest and
  downloader against a downloaded directory (ADR-111 §The asset). Passing
  `modelUri` takes this file down that path with no edit.
*/
// Metro asset requires must be static `require` calls — an `import` of a
// non-code asset resolves to nothing the packager can register.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const BUNDLED_MODEL = require('@acme/avatar/assets/natalie-phone/natalie.gltf');

/**
 * THE PRELOAD (ADR-114). The glTF fetch, the JSON parse, the `.bin`, the eight
 * texture decodes and the material rebuild are the JS-thread cost of the first
 * frame, and none of it needs a canvas. So it is one memoised promise, started
 * by whoever gets there first — the learner shell on entry, long before the
 * tutor screen — and awaited by the stage. The stage adopts the SAME scene
 * graph; there is never a second parse. What this cannot pay ahead is Dawn's
 * pipeline creation, which needs a live surface: that is the remaining cost
 * between mount and first frame, and it is measured, not assumed.
 */
let preloaded: { uri: string; scene: Promise<THREE.Group> } | null = null;

export function preloadNatalie(modelUri?: string): Promise<THREE.Group> {
  const uri = modelUri ?? Image.resolveAssetSource(BUNDLED_MODEL)?.uri;
  if (!uri) return Promise.reject(new Error('the bundled natalie-phone glTF did not resolve'));
  if (preloaded && preloaded.uri === uri) return preloaded.scene;
  const startedAt = Date.now();
  const scene = (async () => {
    await primeLoaderCache(uri);
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      new GLTFLoader().load(
        uri,
        (loaded) => resolve(loaded as unknown as { scene: THREE.Group }),
        undefined,
        (error) => reject(error instanceof Error ? error : new Error(String(error)))
      );
    });
    dropInertVertexColors(gltf.scene);
    if (__DEV__) console.log(`[natalie-preload] parsed in ${Date.now() - startedAt}ms`);
    return gltf.scene;
  })();
  // A failed preload is forgotten, so the stage's own attempt is a real retry.
  scene.catch(() => {
    if (preloaded?.scene === scene) preloaded = null;
  });
  preloaded = { uri, scene };
  return scene;
}

export interface TutorAvatar3DProps {
  /**
   * False whenever she is not on screen — collapsed, a hidden pane, a
   * backgrounded app. The renderer stays alive; the loop does not run.
   */
  active: boolean;
  isSpeaking: boolean;
  /** Mouth openness 0..1 at an audio-clock instant. Read-only by contract. */
  sampleMouth?: (nowMs: number) => number;
  /** Whether sound is coming out THIS FRAME. Preferred over `isSpeaking`. */
  sampleSpeaking?: () => boolean;
  /**
   * The Audio2Face frame for this instant (ADR-112), or null when the playing
   * sentence has no face. Read-only, like `sampleMouth`.
   */
  sampleFace?: () => Shape | null;
  /** Prepared GNM Body v4 motion sampled from the same audio queue; legacy SMPL-X stage ignores it. */
  sampleMotion?: () => PreparedMotionSequence | null;
  /** Seconds until the next scheduled onset, or null. Feeds anticipation. */
  sampleOnset?: () => number | null;
  /** The learner's side of the turn — typing, recording, just sent. */
  sampleCues?: () => TutorCues;
  /** The tone's emotion, from lesson state (doc 32 §4). Eased on this side. */
  emotion?: { category: EmotionCategory; intensity: number } | null;
  /** Session phase where there is no sound to derive it from. */
  phase?: 'thinking' | 'listening';
  reducedMotion?: boolean;
  /** Called once, on any failure that means there will be no frame. */
  onUnavailable?: (reason: string) => void;
  /** Called on the FIRST presented frame — `tutor-stage.ts`'s promotion cue. */
  onFirstFrame?: () => void;
  /** Overrides the bundled dev asset with a downloaded `.gltf` URI. */
  modelUri?: string;
}


/**
 * Fetches the glTF and its `.bin` ourselves and hands them to three through its
 * own cache, because three's `FileLoader` cannot fetch on React Native.
 *
 * THE BUG, measured on the Duo rather than reasoned about. `FileLoader` wraps
 * any response whose `body` is a `ReadableStream` in a progress-reporting
 * stream and re-wraps that in `new Response(stream, …)`. React Native's
 * `Response` is the whatwg-fetch polyfill, which has no stream body support:
 * it stringifies whatever it is given, so `.arrayBuffer()` comes back as the 23
 * bytes of `"[object ReadableStream]"` and `GLTFLoader` reports
 * `JSON Parse error: Unexpected character: o`. Plain `fetch(...).arrayBuffer()`
 * on the same URL returns all 218,678 bytes — the transport is fine, only
 * three's wrapper is not.
 *
 * `Cache.get('file:' + url)` is checked before any request is made, so seeding
 * it is the whole fix: no patched dependency, no deleted global, and the code
 * that runs is three's.
 *
 * THE TEXTURES NEED THE SAME HELP SINCE REACT NATIVE 0.88. `GLTFLoader` routes
 * images through `ImageBitmapLoader` — `fetch` + `blob()` +
 * `createImageBitmap(blob)` — and react-native-webgpu's `createImageBitmap`
 * reads that blob's bytes back out of RN's blob store through
 * `[RCTBridge currentBridge]`. Bridgeless 0.88 has no current bridge, so the
 * lookup returns nothing and every texture fails with "Couldn't retrieve blob
 * data" — the fetch itself is fine (200, 1.2 MB, `image/png`, measured on the
 * Duo). react-native-webgpu also accepts encoded bytes directly, and
 * `ImageBitmapLoader` checks `Cache.get('image-bitmap:' + url)` before it
 * fetches. So every image is fetched as an ArrayBuffer, decoded from bytes,
 * and seeded under that key; three then never touches a blob. The seeded
 * bitmap is decoded with the same option `GLTFLoader` sets on its loader
 * (`colorSpaceConversion: 'none'`), so the pixels are what it would have had.
 *
 * URLs are composed exactly the way `GLTFLoader` composes them, so the keys
 * cannot drift.
 */
async function primeLoaderCache(gltfUrl: string): Promise<void> {
  THREE.Cache.enabled = true;

  const fetchBuffer = async (url: string): Promise<ArrayBuffer> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} for ${url}`);
    return response.arrayBuffer();
  };

  const gltfBytes = await fetchBuffer(gltfUrl);
  THREE.Cache.add(`file:${gltfUrl}`, gltfBytes);

  const base = THREE.LoaderUtils.extractUrlBase(gltfUrl);
  const json = JSON.parse(new TextDecoder().decode(gltfBytes)) as {
    buffers?: { uri?: string }[];
    images?: { uri?: string }[];
  };
  const external = (entries: { uri?: string }[] | undefined): string[] =>
    (entries ?? [])
      .map((entry) => entry.uri)
      .filter((uri): uri is string => typeof uri === 'string' && !uri.startsWith('data:'))
      .map((uri) => THREE.LoaderUtils.resolveURL(uri, base));
  await Promise.all([
    ...external(json.buffers).map(async (url) => {
      THREE.Cache.add(`file:${url}`, await fetchBuffer(url));
    }),
    ...external(json.images).map(async (url) => {
      // One bad texture must not demote her to the 2D mark for the session:
      // skip the seed and three's own loader takes the untextured path.
      try {
        const bitmap = await createImageBitmap(await fetchBuffer(url), {
          colorSpaceConversion: 'none',
        });
        THREE.Cache.add(`image-bitmap:${url}`, bitmap);
      } catch (error) {
        if (__DEV__) console.warn(`[natalie-preload] texture skipped: ${url}`, error);
      }
    }),
  ]);
}

/**
 * How far she angles toward the board while the learner works, in radians.
 *
 * The board pane sits to her viewer-left in the three-pane composition, so a
 * small negative yaw points her at the work rather than at the middle
 * distance. Deliberately well under `TURN_TOWARD.maxRad` (15 degrees): past
 * that the honest move is a step-turn, which this layer does not have, and a
 * command that saturates the clamp every time would read as a held pose rather
 * than as attention.
 */
const TOWARD_BOARD_RAD = -8 * (Math.PI / 180);

/*
  SIX, AND THE SIXTH IS THE DEVICE. `WebGPURenderer` requests its own GPUDevice
  when the option is omitted, and that device is then unreachable — it cannot be
  handed to TypeGPU, shared with Skia Graphite, or torn down in concert with
  anything else (ADR-121). `GPUDeviceProvider` requests one adapter and device
  for its subtree and `useMainDevice` reads it, so the stage below renders on a
  device something else can name.

  The provider mounts HERE rather than above this module, and that placement is
  rule 1 above, not a preference: importing `react-native-webgpu` assigns
  `navigator.gpu` as a side effect, so a provider higher in the tree would charge
  every learner on the 2D path for an import they never use. A provider cannot
  give a value to its own parent, which is why the body is a second component
  rather than this one.

  It renders null while the request is in flight, so the stage mounts once, with
  a device already in hand — the effect below never has to wait for one.
*/
export function TutorAvatar3D(props: TutorAvatar3DProps) {
  return (
    <GPUDeviceProvider>
      <TutorAvatar3DStage {...props} />
    </GPUDeviceProvider>
  );
}

function TutorAvatar3DStage({
  active,
  isSpeaking,
  sampleMouth,
  sampleSpeaking,
  sampleFace,
  sampleOnset,
  sampleCues,
  emotion,
  phase,
  reducedMotion = false,
  onUnavailable,
  onFirstFrame,
  modelUri,
}: TutorAvatar3DProps) {
  const canvasRef = useRef<CanvasRef>(null);
  const { device } = useMainDevice();

  /*
    Every per-frame input goes through a ref, and that is not laziness about
    dependencies — it is the point. The loop below is built ONCE for the life of
    the mount; if `isSpeaking` were a dependency, every turn of the conversation
    would tear down the renderer and reload the body mid-sentence.
  */
  const speakingRef = useRef(isSpeaking);
  const reducedMotionRef = useRef(reducedMotion);
  const sampleMouthRef = useRef(sampleMouth);
  const sampleSpeakingRef = useRef(sampleSpeaking);
  const sampleFaceRef = useRef(sampleFace);
  const sampleOnsetRef = useRef(sampleOnset);
  const sampleCuesRef = useRef(sampleCues);
  /*
    The emotion is EASED here, on the frame loop, by the same `EmotionState`
    the 2D face bus uses (0.4 s smoothstep — an instant baseline change reads
    as a glitch on a face). The prop only sets the target.
  */
  const emotionStateRef = useRef(new EmotionState());
  const phaseRef = useRef(phase);
  const activeRef = useRef(active);
  const onFirstFrameRef = useRef(onFirstFrame);
  const onUnavailableRef = useRef(onUnavailable);

  /*
    Written in an effect rather than during render — a ref write in a render
    body is not safe under concurrent rendering (a render that is thrown away
    would still have moved the loop's inputs). One effect with no dependency
    array: it runs after every commit, which is exactly "the loop sees what the
    last committed render said", and it schedules nothing.
  */
  useEffect(() => {
    speakingRef.current = isSpeaking;
    reducedMotionRef.current = reducedMotion;
    sampleMouthRef.current = sampleMouth;
    sampleSpeakingRef.current = sampleSpeaking;
    sampleFaceRef.current = sampleFace;
    sampleOnsetRef.current = sampleOnset;
    sampleCuesRef.current = sampleCues;
    phaseRef.current = phase;
    activeRef.current = active;
    onFirstFrameRef.current = onFirstFrame;
    onUnavailableRef.current = onUnavailable;
  });

  const presenceRef = useRef<HumanoPresence | null>(null);

  useEffect(() => {
    if (emotion) emotionStateRef.current.set(emotion.category, emotion.intensity);
    else emotionStateRef.current.set('neutral');
  }, [emotion?.category, emotion?.intensity]);

  // A ref, not state: a pane animating open fires `onLayout` every frame, and
  // this component owns a renderer built once per mount.
  const layoutRef = useRef({ width: 0, height: 0 });
  // The truck exists for the Duo's system column beside her pane and nothing
  // else; on a phone or iPad with no column she stays centred like the web.
  const insets = useSafeAreaInsets();
  const truckRef = useRef(0);
  useEffect(() => {
    truckRef.current = insets.right >= HARDWARE_COLUMN_MIN_DP ? CAMERA_TRUCK_X_M : 0;
  }, [insets.right]);

  useEffect(() => {
    let disposed = false;
    let renderer: THREE.WebGPURenderer | null = null;
    /*
      The cleanup's handle on the canvas context — see the teardown below. It
      is a second name for what the async body calls `context` because that one
      is a `const` inside a closure the cleanup cannot reach, and the teardown
      needs it after everything that body owns has gone.
    */
    let surfaceContext: RNCanvasContext | null = null;

    const fail = (reason: string) => {
      if (!disposed) onUnavailableRef.current?.(reason);
    };

    (async () => {
      const canvas = canvasRef.current;
      if (!canvas) return fail('canvas ref was empty after mount');
      const context = canvas.getContext('webgpu');
      if (!context) return fail('getContext("webgpu") returned null');
      surfaceContext = context;

      // The surface comes up at layout size; the drawing buffer has to be
      // scaled to physical pixels or she renders soft on every modern phone.
      const surface: NativeCanvas = canvas.getNativeSurface();
      surface.width = surface.clientWidth * PixelRatio.get();
      surface.height = surface.clientHeight * PixelRatio.get();

      // The preloaded body, or a load started now. `resolveAssetSource`
      // returns null for an asset the packager did not register — a real
      // state on a stale binary, so it is a demote-to-2D rather than a crash.
      const mountedAt = Date.now();
      let body: THREE.Group;
      try {
        body = await preloadNatalie(modelUri);
      } catch (error) {
        return fail(`glTF load failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (disposed) return;
      const gltf = { scene: body };

      const scene = new THREE.Scene();
      addRig(scene);
      scene.add(gltf.scene);

      const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 10);

      /*
        SHE IS NEVER STRETCHED AND NEVER CHANGES SIZE.

        Size is `frameBody`'s half — it ignores aspect. Squish is this half: the
        drawing buffer does not follow the view (`SurfaceInfo::resize`: "does
        not resize the drawing buffer: that tracks canvas.width/height"), so
        without this the compositor scales a stale texture into the new pane
        width and she stays fat, or thin, for good.

        From `onLayout`, not `canvas.clientWidth`. `getCurrentTexture` does
        refresh clientWidth from the surface, but on the Duo it never moved
        through a pane toggle and she stayed squashed.
      */
      let framedWidth = 0;
      let framedHeight = 0;
      /*
        The truck is part of the framing, so it is part of the early-out too.
        `truckRef` is written from an effect, and a rotation can land the new
        layout a frame before it: checked on size alone, that frame refits with
        the old offset and every later frame returns early, leaving her framed
        for the previous hardware edge.
      */
      let framedTruck = Number.NaN;
      const scale = PixelRatio.get();
      const refit = () => {
        const layout = layoutRef.current;
        const width = Math.round(layout.width * scale);
        const height = Math.round(layout.height * scale);
        const truck = truckRef.current;
        if (width === framedWidth && height === framedHeight && truck === framedTruck) return;
        if (width === 0 || height === 0) return;
        framedWidth = width;
        framedHeight = height;
        framedTruck = truck;
        // Writes canvas.width/height, which is what getCurrentTexture
        // reconfigures on. `false`: three would otherwise write
        // `domElement.style`, which this canvas has not got.
        renderer?.setSize(width, height, false);
        camera.aspect = width / height;
        frameBody(camera, gltf.scene);
        camera.translateX(truck);
      };

      const presence = createHumanoPresence(gltf.scene);
      presenceRef.current = presence;

      /*
        Refused, not defaulted. `useMainDevice` types the device nullable because
        the provider requests it asynchronously — but the provider renders null
        until it resolves, so this component does not exist without one. Passing
        `device ?? undefined` would compile and then quietly reinstate the bug
        the provider was added to remove: three would request a second device
        nobody else can reach, and it would look like it worked.
      */
      if (!device) return fail('GPUDeviceProvider mounted the stage without a device');

      renderer = new THREE.WebGPURenderer({
        antialias: true,
        alpha: true,
        canvas: context.canvas,
        context,
        device,
      });
      // A transparent clear, so the stage's own ground (`bg-surface-stage` on
      // the wrapper) shows behind her instead of the renderer's black.
      renderer.setClearColor(0x000000, 0);
      try {
        // Awaited. Fire-and-forget lets the first render race device creation,
        // and on a cold pipeline cache that race is lost often enough to look
        // like "WebGPU doesn't work on this phone".
        await renderer.init();
      } catch (error) {
        return fail(`renderer.init() failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (disposed) return;

      let lastMs = 0;
      let announced = false;

      renderer.setAnimationLoop((timeMs: number) => {
        const delta = lastMs === 0 ? 1 / 60 : (timeMs - lastMs) / 1000;
        lastMs = timeMs;

        /*
          The gate. Not `setAnimationLoop(null)` on the inactive edge: three's
          loop is also what keeps the surface's swapchain warm, and stopping and
          restarting it per pane toggle is where #445's unrecoverable state
          lives. Skipping the work is the cheap, reversible form of the same
          thing — no draw, no present, no morph write.
        */
        if (!activeRef.current) return;

        refit();

        const speaking = sampleSpeakingRef.current?.() ?? speakingRef.current;
        const mouth = speaking ? (sampleMouthRef.current?.(timeMs) ?? 0) : 0;
        const face = speaking ? (sampleFaceRef.current?.() ?? null) : null;
        const cues = sampleCuesRef.current?.();
        const onset = sampleOnsetRef.current?.() ?? null;
        /*
          Listening is half of human. The learner typing or talking is
          `listening` whatever the store says — that is what the backchannel
          nods hang off — and their send is the pause event the torso turns
          on. Speech still wins: sound coming out is the phase.
        */
        const phase = speaking
          ? 'speaking'
          : cues?.partnerSpeaking
            ? 'listening'
            : (phaseRef.current ?? 'waiting');
        presence.step(delta, {
          speaking,
          phase,
          mouth,
          face,
          emotion: emotionStateRef.current.step(delta),
          partnerPauseEvent: cues?.partnerPauseEvent ?? false,
          timeUntilOnset: onset ?? undefined,
          reducedMotion: reducedMotionRef.current,
          cameraPosition: camera.position,
          /*
            THE VOICE REACHES THE BODY. `speechEnergy` was an input the writer
            has always accepted and NOTHING has ever passed — so `energyWired`
            stayed false, `energyScale` pinned at 1 and `energyMix` at 0, and
            the quiet-scale reduction plus the 4 Hz second octave on torso yaw
            and both shoulders were disengaged on every device. Her body was
            exactly as animated mid-sentence as in silence.

            `mouth` is the jaw opening the queue already samples this frame,
            which tracks vocal amplitude closely enough to drive amplitude (it
            is not being used as a viseme here — the mouth gets that value in
            its own right above). The engine smooths it on `speechEnergy.tauS`,
            so no extra filtering belongs at this call site.
          */
          speechEnergy: mouth,
          /*
            AND SHE TURNS TOWARD THE WORK. Also never passed before, so both
            turn followers pinned at zero and the 15 degree command clamped
            below it was unreachable. While the learner is working she angles
            toward the board; while she is talking she comes back to square.
            `TURN_TOWARD` clamps and eases this, and by its own contract it
            moves neck, chest and spine2 only — never the hips or legs.
          */
          faceYawRad: speaking ? 0 : TOWARD_BOARD_RAD,
        });

        /*
          A THROWING FRAME STOPS THE LOOP.

          Anything Dawn refuses — a shader it will not compile, a destroyed
          device, a surface that went away — surfaces here as an exception, and
          it surfaces EVERY frame. Without this the app burns 60 identical
          errors a second behind a black view, which is both a battery fire and
          a log nobody can read. One report, loop off, demote to 2D.
        */
        try {
          renderer?.render(scene, camera);
          // Three draws into the surface; the surface is not shown until it is
          // presented. Omitting this is a black view behind a healthy loop.
          context.present();
        } catch (error) {
          renderer?.setAnimationLoop(null);
          fail(`render failed: ${error instanceof Error ? error.message : String(error)}`);
          return;
        }

        if (!announced) {
          announced = true;
          // The number ADR-114 budgets: mount → first presented frame, with
          // the body already parsed. What is left in it is the renderer init
          // and Dawn's first-draw pipeline creation.
          if (__DEV__) console.log(`[natalie-stage] first frame ${Date.now() - mountedAt}ms after mount`);
          onFirstFrameRef.current?.();
        }
      });
    })();

    return () => {
      // GENUINE UNMOUNT ONLY — see the header. A pane toggle flips `active`.
      disposed = true;
      presenceRef.current = null;
      if (!renderer) return;
      renderer.setAnimationLoop(null);
      /*
        UNCONFIGURE BEFORE DISPOSE, OR ANDROID KILLS THE PROCESS.

        `renderer.dispose()` destroys the Dawn device. The native TextureView
        is dropped by Fabric a frame or two LATER, and its detach releases the
        `wgpu::Surface` — whose swapchain still points at the device that is
        now gone. Dawn walks it anyway: `~Surface` → `DetachFromSurface` →
        `FencedDeleter::DeleteWhenUnused` → `pthread_mutex_lock(nullptr+0x20)`
        → SIGSEGV, with no JS frame anywhere in the tombstone.

        `unconfigure()` detaches that swapchain while the device is still
        alive, so the later release has nothing left to walk. It is the whole
        fix, and it has to be here rather than in the async body: the surface
        outlives everything that body owns.
      */
      surfaceContext?.unconfigure();
      renderer.dispose();
    };
    // Built once per mount. `modelUri` changes WHICH body is on the stage;
    // `device` changes WHICH GPU the renderer is bound to. Both are reasons to
    // rebuild and nothing else is — a renderer left pointing at a device that
    // has gone away renders nothing and reports nothing, which is the failure
    // ADR-121 names. The provider resolves the device before this component
    // mounts, so in practice this array fires once.
  }, [modelUri, device]);

  /*
    Rest her when the loop stops, so the last painted frame is a calm one rather
    than whatever half-open mouth the freeze happened to catch.
  */
  useEffect(() => {
    if (!active) presenceRef.current?.rest();
  }, [active]);

  return (
    <View
      style={{ flex: 1 }}
      onLayout={(event) => {
        layoutRef.current = event.nativeEvent.layout;
      }}>
      <Canvas ref={canvasRef} style={{ flex: 1 }} />
    </View>
  );
}

export default TutorAvatar3D;
