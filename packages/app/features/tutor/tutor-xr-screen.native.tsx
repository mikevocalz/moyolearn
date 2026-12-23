'use client';
// The existing lesson in space: one BoardSession and one audioQueue owner.
// Quickdraw stays in a native WebView. Android binds it to a Viro live texture;
// Vision Pro displays its raster with current ink layered above it. Both send
// calibrated spatial pointer samples to that same editor.
// The navigator captures its initial scene, so scene state comes from stores
// and active runtime handles. Workspace placement is latched until Recenter.
//
// THE ROOM. Lesson, board and conversation are three `SpatialPanel`s from
// viro-external, each moved, turned and resized on its own; Natalie stands
// between the board and her words, and the dock holds what belongs to none of
// them. It all opens at once, behind the Rive preloader, when she is in the
// scene (`xr-room/RoomGate`). This file wires the lesson to it and decides
// nothing about where anything goes: that is `room-layout.ts`.
// SOT: board-session.ts · xr-room/ · packages/ui/xr/room-layout.ts
//      modules/board-texture · quickdraw-spatial-adapter.ts · @viro-external/ui
// SOT-KEYWORDS: xr live whiteboard room controller muse stylus tutor voice session native

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import {
  ViroAmbientLight,
  ViroARScene,
  ViroScene,
  isVisionOS,
  ViroController,
  ViroDirectionalLight,
  ViroTrackingStateConstants,
  ViroXRSceneNavigator,
  checkPermissions,
  requestRequiredPermissions,
  type ViroTrackingState,
} from '@reactvision/react-viro';
import {
  Button,
  countImages,
  isSkiaWhiteboard,
  MAX_TUTOR_IMAGES,
  Text,
  useInstanceStore,
  useStore,
  WhiteboardBoard,
  type WhiteboardCalibration,
  type WhiteboardHistory,
  type WhiteboardDiff,
  type WhiteboardDiffSource,
  type WhiteboardHandle,
} from '@acme/ui';
import { View as UiView } from '@acme/ui/primitives';
import { MusePenInput, QuickDrawSpatialSurface } from '@viro-external/ui';
import { useForgePenConnection } from './forge-pen-connection.native';
import { useForgeBoardExport } from './forge-board-export-ui.native';
import type { MuseVerificationFrame } from './forge-pen-verification';
import {
  BoardPointer,
  BoardTextureHost,
  SpatialStylusBoardInput,
  XrBoardInk,
  XrBoardRaster,
  uncoveredRecords,
  boardLayer,
  DOCK,
  placeNatalie,
  ROOM,
  roomPose,
  workspaceHeadOf,
  XR_COLOR,
  XR_MATERIAL,
  boardComposition,
  boardSurfacePixels,
  placeInFrontOf,
  spatialDistance,
  spatialSpacing,
  type BoardTextureBinding,
  type XrHeadPose,
  type XrVector3,
  type XrSurfaceInput,
} from '@acme/ui/xr';
import { buttonSizeForBand } from '../capture';
import {
  acquireBoardSession,
  boardSessionKey,
  releaseBoardSession,
  type BoardSession,
} from './board-session.ts';
import { boardPersistence } from './board-storage.ts';
/* `.native` in the specifier for the same reason `Whiteboard` is imported from
   the package's native fork: the hook reaches the engine handle, and nothing on
   a web resolver's path may name it. */
import { useBoardRaster } from './board-raster.native.ts';
/* `.native` implicitly — this file is itself a `.native` fork, and she mounts a
   Viro object nothing on a web resolver's path may name. */
import { XrNatalie } from './XrNatalie.native.tsx';
import { useTutorStore } from './tutor.store.ts';
import type { TutorXrLessonArt, TutorXrScreenProps } from './tutor-xr-screen.types.ts';
import { SPATIAL_PERMISSIONS, spatialPermissionsGranted } from './xr-capability.ts';
/* Bare specifier, so the `.native` fork is what a native bundle resolves and
   nothing on a web resolver's path ever names the renderer. */
import { currentXrEligibility } from './xr-eligibility';
import { BoardPanel, paperGeometry, paperRouter } from './xr-room/BoardPanel.native.tsx';
import { ChatPanel } from './xr-room/ChatPanel.native.tsx';
import { LessonPanel } from './xr-room/LessonPanel.native.tsx';
import { RoomDock, type DockKey } from './xr-room/RoomDock.native.tsx';
import { RoomGate } from './xr-room/RoomGate.native.tsx';
import { useXrRoom } from './xr-room/xr-room.store.ts';
import { panelStateOf, useXrSession, type XrPhase } from './xr-session.store.ts';
import { useXrVoice } from './xr-voice.native.ts';
import { createMoyoQuickDrawAdapter } from './quickdraw-spatial-adapter.ts';
import { NativeBoardPaper, useNativeBoardEnabled } from './native-board.native.tsx';


/** This presentation's id, so its own strokes are not echoed back at it. */
const PRESENTATION_ID = 'tutor-xr';
const VISIONOS = isVisionOS();


/**
 * The live objects the scene needs and cannot be handed as props.
 *
 * `ViroARSceneNavigator` captures `initialScene` in its constructor and renders
 * it as a component type from then on, so neither the scene function nor its
 * `passProps` can be replaced by a later render. Anything the scene must react
 * to therefore travels through a store (`useXrSession`); anything it merely
 * needs a reference to — the engine handle, the session, the way out — travels
 * through this holder, set by the screen that owns them.
 *
 * One entry rather than a map because there is exactly one spatial screen: it
 * is a full-immersion route, and a second would be a second headset.
 */
const active: {
  /** The Rive lesson and its loader, once they are in hand. Null draws words. */
  lessonArt: TutorXrLessonArt | null;
  engine: WhiteboardHandle | null;
  session: BoardSession | null;
  onExit: () => void;
  onSavePng: () => void;
  onConnectPen: () => void;
  onDisconnectPen: () => void;
  onMuseFrame: (frame: MuseVerificationFrame) => void;
  onAsk: (png: string | null, spoken?: string) => void;
  /**
   * THE LAST CALIBRATION VERDICT, and it is here rather than in the store
   * because it is never rendered from — the phase is.
   *
   * It exists because two other things promote the board to `ready` and neither
   * of them knows anything about the engine's mapping: the engine reporting an
   * editor, and the renderer reporting that tracking came back. A calibration
   * failure that lands while the phase is still `checking` is DROPPED by the
   * transition table, and a tracking blink after one would otherwise clear it —
   * either way a child ends up on a board whose ink lands somewhere they did
   * not point, with the screen saying it is ready. So both promotions read this
   * first and re-assert the interruption instead.
   *
   * It starts `true` — the board is trusted until it says otherwise — which is
   * the same direction the engine itself starts in: nothing is injected before
   * `mounted`, and `mounted` is what runs the first probe.
   */
  inkAligned: boolean;
  /**
   * WHERE THE CHILD'S HEAD IS, as the renderer last reported it.
   *
   * Here and not in the store for the reason `inkAligned` is: it arrives on a
   * renderer callback at frame rate and nothing renders from it. What reads it
   * is placement — the first pose the scene sees, and every recenter after
   * that — and both write a placement into the store, which is the thing the
   * composition is actually drawn from.
   */
  head: XrHeadPose | null;
  /**
   * The scene itself, for the one thing only it can answer: where the head is.
   *
   * `onCameraTransformUpdate` is SILENT ON A HEADSET — `notifyCameraTransform`
   * is called by the AR, Cardboard, Daydream and OVR input controllers and by
   * no one else, so the OpenXR path never emitted it (fixed in the fork for
   * 3.0.0-moyo.3, still absent on any binary older than that). The pull
   * `getCameraOrientationAsync` goes through `VRTCameraModule` and works on
   * every build, which is why placement hangs off it rather than off the event.
   */
  scene: ViroARScene | ViroScene | null;
} = {
  lessonArt: null,
  engine: null,
  session: null,
  onExit: () => undefined,
  onSavePng: () => undefined,
  onConnectPen: () => undefined,
  onDisconnectPen: () => undefined,
  onMuseFrame: () => undefined,
  onAsk: () => undefined,
  inkAligned: true,
  head: null,
  scene: null,
};

/**
 * QuickDraw on Skia has no page to put on the paper, so the scene draws the
 * document: Forge where the build links it, else a picture with live strokes.
 */
const useDrawnBoard = () => useInstanceStore(() => ({ drawn: isSkiaWhiteboard() })).getState().drawn;

/** The engine handle, as a stable reader — see `strokeOpen` in `BoardScene`. */
const readEngine = () => active.engine;

/*
  THE VIRO-EXTERNAL SURFACE'S ADAPTER, ONE PER PROCESS. Created at module
  level because the scene that mounts `QuickDrawSpatialSurface` is captured by
  the navigator's constructor — an adapter built in a render would be the one
  the constructor never sees. Its verbs are late reads of `active`, so it is
  correct before the engine attaches and after it goes away.
*/
const quickdrawAdapter = createMoyoQuickDrawAdapter(readEngine, () => active.session);

/** Her name, in one place. */
const TUTOR_NAME = 'Natalie';

/** The page's layer on the paper, stable so a stroke never re-measures it. */
const PAGE_POSITION: [number, number, number] = [0, 0, boardLayer.raster];

/** The composition's own case, so the two callers that place it cannot disagree. */
const BOARD_PLACE = { distanceM: spatialDistance.board, dropM: boardComposition.anchorDrop };

/**
 * Whether a pose is a located head rather than the renderer's first-frame
 * identity. Measured on the PICO: the camera reports from the ORIGIN with a
 * zero-length forward for the opening frames, and a placement latched off one
 * of those is the exact floor-level composition this predicate exists to end.
 * Real tracking never lands on the mathematical origin.
 */
function isCredibleHeadPose(pose: XrHeadPose): boolean {
  const [px, py, pz] = pose.position;
  const [fx, , fz] = pose.forward;
  if (![px, py, pz, fx, fz].every(Number.isFinite)) return false;
  if (Math.hypot(fx, fz) < 1e-3) return false;
  return Math.hypot(px, py, pz) > 1e-3;
}

/** Where a board goes when the engine's mapping is the thing that is wrong. */
const INK_INTERRUPTED = { kind: 'interrupted', reason: 'calibration-failed' } as const;

/**
 * The phase a board that has an engine and a scene should be in — `ready`,
 * unless the last thing the engine said about its own mapping was that it is
 * wrong. One expression, because both promotion sites have to make the same
 * call and a second copy is a second answer.
 */
function readyOrInterrupted(): XrPhase {
  return active.inkAligned ? { kind: 'ready' } : INK_INTERRUPTED;
}

/**
 * THE RENDERER'S OWN VERDICT ON WHETHER IT KNOWS WHERE THE ROOM IS.
 *
 * `ViroARScene.onTrackingUpdated` is the only signal in the installed package
 * that reports this, and its three states are an enum, not booleans
 * (`ViroTrackingStateConstants`). Limited and unavailable are BOTH interruptions
 * and are kept apart only in the reason, because a child cannot act on the
 * difference — the answer to each is the same one: wait, your work is safe.
 *
 * A module-level handler rather than a callback built in the scene: the scene is
 * captured by the navigator's constructor, so a handler rebuilt on a later
 * render would never be installed anyway, and one that closes over nothing
 * cannot go stale. It reads the store through `getState` for the same reason.
 *
 * TRACKING RETURNING IS NOT READINESS. Normal tracking promotes an INTERRUPTED
 * board back to ready and does nothing else; a scene that tracked the room
 * before the engine had an editor would otherwise announce a drawable board a
 * child's pencil falls straight through. The lifecycle table enforces it —
 * `preparing → ready` is the engine's move to make, not the renderer's.
 */
function handleTrackingUpdated(state: ViroTrackingState): void {
  const { advance, phase } = useXrSession.getState();
  if (state === ViroTrackingStateConstants.TRACKING_NORMAL) {
    /*
      THE ROOM COMING BACK DOES NOT VOUCH FOR THE ENGINE. This used to promote
      any interruption at all, so a tracking blink over a board whose mapping
      had already failed handed the child a `ready` board that still put ink in
      the wrong place — and it cleared the one sentence telling them why. The
      renderer only gets to end the interruption it caused.
    */
    /*
      The first normal tracking report is where the composition gets placed:
      before it the runtime has no head pose to give, and after it the answer
      is stable. `active.head` is the once-only latch.
    */
    if (active.head === null) void placeFromHead();
    if (phase.kind === 'interrupted') advance(readyOrInterrupted());
    return;
  }
  advance({
    kind: 'interrupted',
    reason:
      state === ViroTrackingStateConstants.TRACKING_UNAVAILABLE
        ? 'tracking-lost'
        : 'tracking-limited',
  });
}

/**
 * Ask the renderer where the child is, and put the composition in front of
 * them.
 *
 * THE PULL EXISTS BECAUSE THE PUSH DOES NOT. Measured on a PICO 4 Ultra: the
 * board, the rail and Natalie all rendered at the child's feet, because a
 * floor-referenced runtime makes `[0, -0.1, -1.5]` mean "10 cm above the
 * carpet" and the event that was supposed to correct it never fired.
 * `VROInputControllerOpenXR::onProcess` simply did not call
 * `notifyCameraTransform` — every other controller in the renderer does.
 *
 * So the placement is driven by a FACT the scene can be asked for at a moment
 * that means something: tracking going normal. Not a timer, not a retry loop —
 * the runtime saying it knows where the room is is exactly when it can also
 * say where the head is.
 */
async function placeFromHead(): Promise<void> {
  const scene = active.scene;
  if (scene === null) return;
  try {
    const orientation = (await scene.getCameraOrientationAsync()) as {
      position: number[];
      forward: number[];
    };
    /* The module answers with plain arrays; a short one is a runtime that has
       not answered at all, and reading [2] off it would be a silent NaN. */
    if (orientation.position.length < 3 || orientation.forward.length < 3) return;
    const pose: XrHeadPose = {
      position: [orientation.position[0]!, orientation.position[1]!, orientation.position[2]!],
      forward: [orientation.forward[0]!, orientation.forward[1]!, orientation.forward[2]!],
    };
    /* A runtime that has not located the head yet answers with the origin and
       a zero forward; placing off that would put the board back on the floor. */
    if (!isCredibleHeadPose(pose)) {
      if (__DEV__) console.log('[tutor-xr] camera pull: pose not credible yet', pose.position);
      return;
    }
    active.head = pose;
    if (__DEV__) console.log('[tutor-xr] placing from camera pull', pose.position);
    useXrSession.getState().setPlacement(placeInFrontOf(pose, BOARD_PLACE));
  } catch {
    /* An older binary without the camera module keeps the pending placement,
       which is the same board a metre and a half out, just not turned. */
  }
}

/**
 * THE CHILD'S HEAD, EVERY FRAME, AND THE ONE FRAME IT DECIDES ANYTHING.
 *
 * `onCameraTransformUpdate` is how a scene that cannot close over state learns
 * where its user is. Two things read it and both write a placement rather than
 * rendering from the pose: the FIRST pose after the scene mounts, which is what
 * puts the board in front of the child instead of at the scene origin, and
 * recenter.
 *
 * WHY THE FIRST POSE MATTERS MORE THAN IT SOUNDS. The composition opened at a
 * constant `[0, -0.1, -1.5]`, which is "just below the eye line, 1.5 m out"
 * only when the scene's origin is the head. A PICO references it to the FLOOR,
 * so on device the board, the rail and Natalie were at the child's feet with
 * the panel above them still saying the board was in front of them. The fix is
 * not a height to subtract — see `board-placement.ts`.
 *
 * It fires at frame rate and does nothing on all but the first, which is why
 * the pose lives in the holder and the guard is a null check rather than a
 * comparison: a placement written every frame would fight the child's own drag.
 */
function handleCameraTransform(transform: { position: XrVector3; forward: XrVector3 }): void {
  const pose: XrHeadPose = { position: transform.position, forward: transform.forward };
  /*
    THE LATCH IS ON CREDIBILITY, NOT ON ARRIVAL. The first build of this
    handler placed off the FIRST event — and on the PICO the first event is
    frame one, head at the origin, before tracking has settled. The garbage
    pose won the latch and the whole composition stayed at the floor. Now an
    identity pose neither places nor becomes `active.head`: recenter must not
    read it either.
  */
  if (!isCredibleHeadPose(pose)) return;
  active.head = pose;
}

/** How long a bind may take before a child is told it is not coming. */
const BOARD_LATE_MS = 10_000;
/** How long an armed Clear stays armed. */
const CLEAR_ARMED_MS = 5_000;

/** Why the board is not taking ink, in one line, or nothing when it is. */
function boardStatus(phase: XrPhase, drawable: boolean, late: boolean, skipped: number): string {
  if (phase.kind === 'interrupted') {
    switch (phase.reason) {
      case 'calibration-failed': return 'Checking your pen. Your work is safe.';
      case 'tracking-lost':
      case 'tracking-limited': return 'Finding your room. Look around slowly.';
    }
  }
  if (!drawable) return late ? 'Your board could not open here.' : 'Bringing your board over…';
  if (skipped > 0) return `${skipped} ${skipped === 1 ? 'thing shows' : 'things show'} on your normal board only.`;
  return '';
}

function BoardScene() {
  const foreground = useXrRoom((s) => s.foreground);
  useEffect(() => {
    useXrRoom.setState({ foreground: AppState.currentState === 'active' });
    const subscription = AppState.addEventListener('change', (state) => useXrRoom.setState({ foreground: state === 'active' }));
    return () => subscription.remove();
  }, []);
  const phase = useXrSession((s) => s.phase);
  const placement = useXrSession((s) => s.placement);
  /* Forge preview is opt-in and requires the linked native backend. */
  const nativeBoard = useNativeBoardEnabled();
  const drawnBoard = useDrawnBoard();
  const eye = useMemo<XrVector3>(
    () => workspaceHeadOf(placement, BOARD_PLACE.distanceM, BOARD_PLACE.dropM),
    [placement],
  );
  const yawDeg = placement.rotation[1];

  const natalie = useXrRoom((s) => s.natalie);
  const attempt = useXrRoom((s) => s.attempt);
  const open = useXrRoom((s) => s.open);
  const expanded = useXrRoom((s) => s.expanded);
  const moreOpen = useXrRoom((s) => s.moreOpen);
  const askFailed = useXrRoom((s) => s.askFailed);
  const boardLate = useXrRoom((s) => s.boardLate);

  const clearArmed = useXrSession((s) => s.clearArmed);
  const setClearArmed = useXrSession((s) => s.setClearArmed);
  const history = useXrSession((s) => s.boardHistory);
  const paletteOpen = useXrSession((s) => s.paletteOpen);
  const skipped = useXrSession((s) => s.skippedRecords);
  const boardTextureBound = useXrSession((s) => s.boardTextureBound);
  useEffect(() => {
    if (boardTextureBound || VISIONOS || drawnBoard) return;
    const timer = setTimeout(() => useXrRoom.setState({ boardLate: true }), BOARD_LATE_MS);
    return () => clearTimeout(timer);
  }, [boardTextureBound, drawnBoard]);
  useEffect(() => {
    if (!clearArmed) return;
    const timer = setTimeout(() => setClearArmed(false), CLEAR_ARMED_MS);
    return () => clearTimeout(timer);
  }, [clearArmed, setClearArmed]);
  const tool = useXrSession((s) => s.tool);
  const ink = useXrSession((s) => s.ink);
  const asking = useXrSession((s) => s.asking);
  const band = useXrSession((s) => s.band);
  const revision = useXrSession((s) => s.revision);

  const tutorThinking = useTutorStore((s) => s.state.kind === 'thinking');
  const problem = useTutorStore((s) => s.problem);
  const skill = useTutorStore((s) => s.skillTitle);
  const attachmentsFull = useTutorStore((s) => countImages(s.attachments) >= MAX_TUTOR_IMAGES);

  const session = active.session;

  /*
    Whether a stroke this scene opened is still open, mirrored from what was
    handed to the engine rather than asked for back. A ref and not state: it
    changes at pointer rate and nothing renders from it — it exists so a stroke
    can be closed if the board stops accepting ink half way through one.
  */
  const drawing = useRef(false);
  /* Read through a stable function rather than passed as a value: the hook's
     effect must not re-run because a ref's contents moved, and `active.engine`
     is set by an effect in the screen above rather than by a render. */
  const strokeOpen = useCallback(() => drawing.current, []);

  /*
    The records, re-read when the document moves. Not memoised on `session`
    alone: the whole point of `revision` is that the document mutates in place.
  */
  const store = useMemo(() => {
    void revision;
    if (session === null) return {};
    return (session.doc.snapshot() as { document: { store: Record<string, unknown> } }).document
      .store;
  }, [revision, session]);

  /*
    THE BOARD AS A PICTURE, for when the page itself is not on the paper.
    `boardTextureBound` is the host's answer to one bind attempt
    (`BoardTextureHost`): bound, the child looks at the engine's own surface and
    a raster would be a second, older copy of it; not bound, the raster plus the
    strokes too new to be in it IS the board (`board-raster.native.ts`).

    It does not need a server session. `useBoardRaster` already refuses to fire
    without an engine handle, which is the condition that actually matters.
  */
  const raster = useBoardRaster(readEngine, store, !boardTextureBound && foreground, strokeOpen);
  /*
    DRAWABLE ON EITHER PRESENTATION. Gating on the bind alone left a board that
    never bound with every control disabled forever.
  */
  const boardDrawable = boardTextureBound || VISIONOS || drawnBoard || raster.uri !== null;
  const pendingInk = useMemo(() => uncoveredRecords(store, raster.covered), [store, raster.covered]);

  const composedState = panelStateOf(phase);
  const live = open && foreground && composedState === 'ready';

  /*
    THE ASK BUTTON IS A MICROPHONE. Press starts listening, press again stops;
    the transcript and the board are queued together so the tutor answers the
    question about the thing the child just drew.
  */
  const voice = useXrVoice({
    enabled: live && boardDrawable,
    onUtterance: (text) => {
      const engine = active.engine;
      const owner = active.session;
      if (!engine || useXrSession.getState().asking) return;
      if (attachmentsFull) { active.onAsk(null, text); return; }
      useXrRoom.setState({ askFailed: false });
      useXrSession.getState().setAsking(true);
      void engine.exportPng().then((png) => {
        if (active.engine !== engine || active.session !== owner) return;
        active.onAsk(png, text);
      }).catch(() => {
        if (active.engine !== engine || active.session !== owner) return;
        useXrSession.getState().queueSay(text);
        useXrRoom.setState({ askFailed: true });
      }).finally(() => {
        if (active.engine === engine) useXrSession.getState().setAsking(false);
      });
    },
  });
  /*
    NONE OF THESE ARE JARGON. In a headset this label is the only way to know
    the microphone is open. The two failures say what to do next: a refused
    microphone is a grown-up's job, and a take that came back empty is worth
    one more try.
  */
  const askLabel = ((): string => {
    if (askFailed) return 'Didn’t send. Try again';
    switch (voice.phase.kind) {
      case 'listening':
        return 'Listening. Press to send';
      case 'starting':
        return 'Opening the microphone…';
      case 'transcribing':
        return 'One moment…';
      case 'blocked':
        if (voice.phase.reason === 'permission') return 'Microphone is off';
        if (voice.phase.reason === 'silent') return 'Didn’t catch that. Try again';
        return 'Microphone unavailable';
      case 'idle':
        return `Ask ${TUTOR_NAME}`;
    }
  })();

  /*
    WHETHER INK WOULD LAND WHERE THE CHILD POINTED. The engine measures this
    itself and reports it (`WhiteboardHandle.calibrate`); the screen turns a
    failure into this phase, and this is where that verdict stops being a
    sentence and starts being enforced.
  */
  const inkLands = !(phase.kind === 'interrupted' && phase.reason === 'calibration-failed');
  const canEdit = live && boardDrawable && inkLands;

  /*
    ONE FUNNEL FOR EVERY POINTER. Rays arrive from the paper's router and the
    pen from `MusePenInput`, both already as `(u, v)` on the sheet; the adapter
    multiplies by the page's pixel size and nothing transforms a second time.

    `strokeSource` says WHO opened the stroke, so a pen sample cannot join a
    line a controller started. Nothing here touches React state: a pointer
    arrives at display rate.
  */
  const stylus = useRef<SpatialStylusBoardInput | null>(null);
  const strokeSource = useRef<number | null>(null);
  const lands = useRef(inkLands);
  useLayoutEffect(() => { lands.current = inkLands; }, [inkLands]);
  const handleSurfaceInput = useCallback((sample: XrSurfaceInput) => {
    /*
      A MEASURED-WRONG MAPPING STOPS THE INK AT THE SEAM. Ink under the wrong
      finger is worse than a stroke that does not appear while the panel says
      why. A stroke already open is CANCELLED rather than left hanging: the
      engine would otherwise keep a half-line whose end the child never chose.
    */
    if (!lands.current) {
      if (!drawing.current) return;
      drawing.current = false;
      strokeSource.current = null;
      quickdrawAdapter.dispatchSurface({ phase: 'cancel', u: sample.u, v: sample.v, source: sample.source });
      return;
    }
    if (strokeSource.current !== null && strokeSource.current !== sample.source) return;
    if (sample.phase === 'begin') {
      strokeSource.current = sample.source;
      drawing.current = true;
    } else if (sample.phase !== 'move') {
      strokeSource.current = null;
      drawing.current = false;
    }
    quickdrawAdapter.dispatchSurface(sample);
  }, []);
  useEffect(
    () => () => {
      /* Unmount mid-stroke closes it — the engine must not hold a line whose
         end never arrives. */
      const sample = stylus.current?.reset();
      if (sample) quickdrawAdapter.dispatchSurface(sample);
    },
    [],
  );

  const canSend = live && !asking && !tutorThinking;
  const canAsk = canEdit && !asking && voice.phase.kind !== 'starting' && voice.phase.kind !== 'transcribing';
  const ask = () => {
    if (!canAsk) return;
    setClearArmed(false);
    useXrRoom.setState({ askFailed: false });
    voice.toggle();
  };
  const askForHint = () => {
    if (canSend) useXrSession.getState().queueSay('Please give me a hint for the current problem without giving away the answer.');
  };
  const checkBoard = () => {
    const engine = active.engine;
    const owner = active.session;
    if (!engine || useXrSession.getState().asking) return;
    useXrSession.getState().setAsking(true);
    useXrRoom.setState({ askFailed: false });
    void engine.exportPng().then((png) => {
      if (active.engine === engine && active.session === owner) active.onAsk(png);
    }).catch(() => { if (active.engine === engine) useXrRoom.setState({ askFailed: true }); })
      .finally(() => { if (active.engine === engine) useXrSession.getState().setAsking(false); });
  };
  const recenter = () => {
    useXrRoom.getState().tidy();
    void placeFromHead();
  };

  const paper = ({ width, height }: { width: number; height: number }) => {
    const forge = (fallback: ReactElement) => nativeBoard && session && foreground
      ? <NativeBoardPaper doc={session.doc} width={width} height={height} position={PAGE_POSITION} fallback={fallback} />
      : fallback;
    if (!boardTextureBound) {
      const picture = (
        <>
          <XrBoardRaster uri={raster.uri} width={width} height={height} />
          <XrBoardInk store={pendingInk} width={width} height={height} onSkippedCount={useXrSession.getState().setSkipped} />
        </>
      );
      return drawnBoard ? forge(picture) : picture;
    }
    /* The WebView board, the default paper and the native board's fallback. */
    const page = (
      <QuickDrawSpatialSurface
        adapter={quickdrawAdapter}
        width={width}
        height={height}
        pageWidth={boardSurfacePixels.width}
        pageHeight={boardSurfacePixels.height}
        movable={false}
        /* `BoardPanel` owns the rays, on both presentations. */
        interactive={false}
        position={PAGE_POSITION}
      />
    );
    return forge(page);
  };

  const dockRows: DockKey[][] = [
    [
      { id: 'leave', label: 'Leave', icon: 'log-out', onPress: () => active.onExit() },
      { id: 'ask', label: askLabel, span: 2.2, icon: 'mic', beside: true, tone: voice.phase.kind === 'listening' ? 'live' : 'lead', disabled: !canAsk, onPress: ask },
      { id: 'recenter', label: 'Recenter', icon: 'locate-fixed', onPress: recenter },
      { id: 'more', label: moreOpen ? 'Less' : 'More', icon: 'ellipsis', onPress: () => useXrRoom.setState({ moreOpen: !moreOpen }) },
    ],
    ...(moreOpen ? [[
      { id: 'size', label: expanded ? 'Smaller board' : 'Bigger board', onPress: () => useXrRoom.getState().setExpanded(!expanded) },
      { id: 'save', label: 'Save picture', disabled: !canEdit || !history.hasMarks, onPress: () => active.onSavePng() },
      { id: 'pen', label: 'Connect pen', onPress: () => active.onConnectPen() },
      ...(VISIONOS ? [] : [{ id: 'unpen', label: 'Disconnect pen', onPress: () => active.onDisconnectPen() }]),
      ...(natalie === 'failed' ? [{ id: 'reload', label: `Reload ${TUTOR_NAME}`, onPress: () => useXrRoom.getState().reloadNatalie() }] : []),
    ]] : []),
  ];

  const carried = useXrRoom((s) => s.her);
  const herPlace = roomPose(eye, yawDeg, carried ?? ROOM[expanded ? 'expanded' : 'calm'].natalie);
  const carryHer = (at: [number, number, number]): [number, number, number] => {
    const { moved, sized, carry } = useXrRoom.getState();
    const room = ROOM[expanded ? 'expanded' : 'calm'];
    const panels = (['lesson', 'board', 'chat'] as const).map((id) => ({
      pose: moved[id] ?? roomPose(eye, yawDeg, room[id]), width: (sized[id] ?? room[id]).width,
    }));
    const place = placeNatalie(eye, yawDeg, at, [...panels, { pose: roomPose(eye, yawDeg, DOCK), width: DOCK.width }]);
    carry(place);
    const { position } = roomPose(eye, yawDeg, place);
    return [position[0], 0, position[2]];
  };
  const herStatus = natalie === 'loading' ? 'On her way' : natalie === 'failed' ? 'Voice and captions' : '';

  const content = (
    <>
      {/*
        THE POINTER, WITHOUT WHICH NOTHING IN THIS SCENE CAN BE PRESSED OR DRAWN
        ON. `onDrag` and `onClick` never fire on an OpenXR headset unless a
        `ViroController` is mounted: it is what raycasts the controller and
        delivers the hit.
      */}
      <ViroController controllerVisibility reticleVisibility
        onControllerStatus={(status: number, source) => {
          // Vendored ViroCore ControllerStatus: DISCONNECTED=4, ERROR=5.
          if ((status === 4 || status === 5) && typeof source === 'number') paperRouter.cancelViroSource(source);
        }} />
      {/*
        THE MUSE PEN, THROUGH THE VIRO-EXTERNAL BRIDGE. Inert where no stylus
        exists (Android/PICO); live on visionOS. Its hits are measured against
        the paper's real place in the room, so it follows a moved board.
      */}
      <MusePenInput
        enabled={canEdit}
        onSample={(frame) => {
          active.onMuseFrame(frame);
          const board = paperGeometry();
          if (board === null) return;
          const input =
            stylus.current ??
            (stylus.current = new SpatialStylusBoardInput(new BoardPointer()));
          const sample = input.handle(frame, board);
          if (sample) handleSurfaceInput(sample);
        }}
      />
      <ViroAmbientLight color="#ffffff" intensity={600} />
      <ViroDirectionalLight color="#ffffff" direction={[0, -1, -0.5]} intensity={800} />
      {/*
        NATALIE, IN THE ROOM, between the board and her own words, standing on
        the floor and turned toward the child. Same voice, same A2F face, same
        idle engine as the 2D pane (`XrNatalie`'s header).

        BESIDE THE GATE, NOT BEHIND IT: a model that is not mounted never loads,
        and the gate is waiting for exactly that.
      */}
      <XrNatalie
        key={attempt}
        active={live}
        revealed={open}
        listening={voice.phase.kind === 'listening'}
        processing={asking || tutorThinking || voice.phase.kind === 'transcribing'}
        position={herPlace.position}
        rotationY={herPlace.yawDeg}
        onCarried={carryHer}
        onStatus={useXrRoom.getState().setNatalie}
      />
      {active.head !== null ? (
        <RoomGate eye={eye} yawDeg={yawDeg} band={band} Art={active.lessonArt?.Loader ?? null} onExit={() => active.onExit()}>
          <LessonPanel
            eye={eye} yawDeg={yawDeg} band={band} Art={active.lessonArt?.Loader ?? null}
            question={problem ?? ''} skill={skill} enabled={live}
            busy={asking || tutorThinking || voice.phase.kind === 'starting' || voice.phase.kind === 'transcribing'}
            hasMarks={history.hasMarks && !attachmentsFull}
            onHint={askForHint} onSubmit={checkBoard}
          />
          <BoardPanel
            eye={eye} yawDeg={yawDeg} band={band} status={boardStatus(phase, boardDrawable, boardLate, boardTextureBound ? 0 : skipped)}
            canEdit={canEdit} tool={tool} ink={ink} history={history} paletteOpen={paletteOpen} clearArmed={clearArmed}
            onTool={(next) => {
              if (!canEdit) return;
              useXrSession.getState().setTool(next);
              active.engine?.setTool(next);
            }}
            onInk={(next) => {
              if (!canEdit) return;
              useXrSession.getState().setInk(next);
              active.engine?.setInk(next);
              if (tool === 'eraser') {
                useXrSession.getState().setTool('draw');
                active.engine?.setTool('draw');
              }
            }}
            onPalette={(next) => useXrSession.getState().setPaletteOpen(next)}
            onUndo={() => { if (canEdit && history.canUndo) session?.doc.undo(); }}
            onRedo={() => { if (canEdit && history.canRedo) session?.doc.redo(); }}
            onClear={() => {
              if (!canEdit || !history.hasMarks) return;
              if (clearArmed) active.engine?.clear();
              setClearArmed(!clearArmed);
            }}
            onKeep={() => setClearArmed(false)}
            onSample={handleSurfaceInput}
            paper={paper}
          />
          <ChatPanel eye={eye} yawDeg={yawDeg} band={band} status={herStatus} canSend={canSend} />
          <RoomDock eye={eye} yawDeg={yawDeg} band={band} rows={dockRows} />
        </RoomGate>
      ) : null}
    </>
  );

  /*
    Quest and PICO use the mixed-reality ViroARScene. Viro's visionOS
    CompositorServices backend excludes VRTARScene and mounts a ViroScene
    through ViroXRSceneNavigator instead. Both roots share this content and
    its board-space pointer mapping.
  */
  if (VISIONOS) {
    return (
      <ViroScene
        ref={(scene) => { active.scene = scene; }}
        onTrackingUpdated={handleTrackingUpdated}
        onCameraTransformUpdate={handleCameraTransform}
      >
        {content}
      </ViroScene>
    );
  }
  return (
    <ViroARScene
      ref={(scene) => {
        active.scene = scene;
      }}
      onTrackingUpdated={handleTrackingUpdated}
      /* Fires from 3.0.0-moyo.3 onward; harmless and unused before that. */
      onCameraTransformUpdate={handleCameraTransform}
    >
      {content}
    </ViroARScene>
  );
}

/** Stable, for the same constructor-capture reason. */
const INITIAL_SCENE = { scene: BoardScene };

interface ScreenState {
  session: BoardSession;
  spatialGranted: boolean;
  /** How many times the engine has reported an editor; 0 is not yet. */
  engineGeneration: number;
}

export function TutorXrScreen({ ageBand, onExit, onAsk, asking = false, loadLessonArt }: TutorXrScreenProps) {
  const penConnection = useForgePenConnection(VISIONOS);
  const boardExport = useForgeBoardExport();
  const drawnBoard = useDrawnBoard();
  useEffect(() => {
    active.onSavePng = () => { void boardExport.save(active.engine); };
    return () => { active.onSavePng = () => undefined; };
  }, [boardExport.save]);
  useEffect(() => {
    active.onConnectPen = penConnection.open;
    active.onDisconnectPen = penConnection.disconnect;
    active.onMuseFrame = penConnection.verifyMuse;
    return () => { active.onConnectPen = () => undefined; active.onDisconnectPen = () => undefined; active.onMuseFrame = () => undefined; };
  }, [penConnection.open, penConnection.disconnect, penConnection.verifyMuse]);
  const sessionId = useTutorStore((s) => s.sessionId);
  const phase = useXrSession((s) => s.phase);
  const advance = useXrSession((s) => s.advance);
  const bumpRevision = useXrSession((s) => s.bumpRevision);

  useEffect(() => {
    let alive = true;
    const settle = (art: TutorXrLessonArt | null) => {
      if (!alive) return;
      active.lessonArt = art;
      useXrRoom.getState().settleLesson();
      /* The holder is not a subscription; this is what the scene hears. */
      bumpRevision();
    };
    if (loadLessonArt) void loadLessonArt().then(settle, () => settle(null));
    else settle(null);
    return () => { alive = false; active.lessonArt = null; };
  }, [loadLessonArt, bumpRevision]);

  const engine = useRef<WhiteboardHandle>(null);

  /*
    THE SAME DOCUMENT THE 2D SCREEN WAS USING. `acquireBoardSession` hands back
    the existing one for this key — the registry outlives both routes, which is
    the whole reason it exists — so there is no restore, no fetch and no empty
    board on the way in.
  */
  const key = boardSessionKey(sessionId);
  const screen = useInstanceStore<ScreenState>(() => {
    /*
      SEEDED BEFORE THE NAVIGATOR EXISTS. The scene cannot be handed a prop, and
      an effect runs after the commit that mounts it: the first frame in the
      headset would be the last visit's room, at the wrong child's key size.
    */
    useXrSession.getState().setBand(ageBand);
    useXrRoom.getState().enter();
    /* This visit places itself, and waits for its own head pose to do it. */
    active.head = null;
    return { session: acquireBoardSession(key, boardPersistence), spatialGranted: VISIONOS, engineGeneration: 0 };
  });
  const session = useStore(screen, (s) => s.session);
  const spatialGranted = useStore(screen, (s) => s.spatialGranted);
  const engineGeneration = useStore(screen, (s) => s.engineGeneration);
  const ready = engineGeneration > 0;

  /*
    A CHANGED KEY IS A DIFFERENT BOARD, AND THIS SCREEN CAN SEE ONE CHANGE.

    The key was read once and the session held forever, which was wrong here in
    a way it is not on a screen that cannot outlive the change: a child can
    press Ask in the headset, which sends a turn, which is the moment the server
    session is created and `sessionId` goes from null to a real id. The 2D
    workbench re-acquires on that, and two boards must not disagree about which
    document they are on: this screen once kept drawing into the DRAFT. The child would have
    come back to a board missing everything they wrote in space.

    One layout effect owns the whole swap. The new document is held before the
    old one is let go, and the server id reaches only the document it names: a
    draft told a real id would fetch that board into itself.
  */
  const held = useRef(key);
  useLayoutEffect(() => {
    const previous = held.current;
    if (previous !== key) {
      held.current = key;
      screen.setState({ session: acquireBoardSession(key, boardPersistence) });
      releaseBoardSession(previous);
    }
    screen.getState().session.setSessionId(sessionId);
  }, [key, screen, sessionId]);

  /* The hold is released on the way out, and only there. */
  useEffect(() => () => releaseBoardSession(held.current), []);

  /*
    LEAVING IS A STATE BEFORE IT IS A POP. `exiting` stops the panel handing the
    surface any more rays — `XrPanel` only draws in `ready` and `interrupted` —
    so a stroke in flight is abandoned rather than committed at whatever point
    the ray happened to be when the route went away.
  */
  const handleExit = useCallback(() => {
    advance({ kind: 'exiting' });
    onExit();
  }, [advance, onExit]);

  /*
    The scene reads these rather than receiving them — see `active`.

    `engine` IS DELIBERATELY NOT CLEARED HERE, and that is the whole reason this
    effect and the attach effect below are separate. They have different
    dependencies: this one re-runs whenever the callbacks change identity, the
    attach one only when the engine or the session does. Clearing the handle
    from this cleanup therefore nulled it on an ordinary re-render and nothing
    ever put it back — the ray kept hitting the paper and no ink appeared, with
    no error anywhere. Whoever sets a slot clears it.
  */
  useEffect(() => {
    active.session = session;
    active.onExit = handleExit;
    active.onAsk = onAsk;
    return () => {
      active.session = null;
      active.onExit = () => undefined;
      active.onAsk = () => undefined;
    };
  }, [handleExit, onAsk, session]);

  useEffect(() => {
    useXrSession.getState().setAsking(asking);
  }, [asking]);

  /* The first band is seeded with the screen's store; this is a later change. */
  useEffect(() => {
    useXrSession.getState().setBand(ageBand);
  }, [ageBand]);

  /*
    `onRecords` rather than `onRemote`: this renderer must see the child's OWN
    strokes, and the engine subscription is deliberately blind to them (see
    `board-doc`). A counter rather than the records themselves, because a Yjs
    document mutates in place and must never become React state.
  */
  useEffect(() => session.doc.onRecords(() => bumpRevision()), [bumpRevision, session]);
  useEffect(() => session.doc.onHistory((history) => {
    const state = useXrSession.getState();
    state.setBoardHistory({ ...history, hasMarks: state.boardHistory.hasMarks });
  }), [session]);

  /*
    STEP ONE: WHY THIS BINARY ON THIS DEVICE COULD NOT OPEN A BOARD IN SPACE.

    The store has already asked WHETHER — `openingPhase` calls the same
    `currentXrEligibility`, synchronously, to decide between opening at
    `preparing` and opening at `checking`. What it deliberately does not do is
    name the reason: `unsupported` is a phase with no way out but `exiting`, and
    a module evaluating at import time should not be able to put a child in one
    before anything has been asked to open. So the verdict is re-read here,
    where there is a screen to render it on, and the two answers cannot disagree
    because they are one function over module-level constants.

    Runs once. `phase` is deliberately NOT a dependency — this is the entry
    check, and re-running it when the phase moves is how a screen ends up asking
    for the camera again after the child has answered.
  */
  /*
    THE SCENE WAITS FOR THE CAMERA ANSWER ON QUEST AND PICO. There the
    navigator does not render the scene: it launches `VRActivity`, which takes
    the display, and unmounting the navigator does not finish it. Mounted at
    `preparing` before `checkPermissions` answered, a fresh install (camera
    not yet granted) opened the scene, then fell back to the primer in the 2D
    activity BEHIND it: the child saw a board that never became drawable and
    no way to grant the camera. Measured on a Quest 3S, 2026-10-14: phase
    `permission-required`, `android.permission.CAMERA` granted=false, the
    WebView engine ready, `BoardTextureHost live=false`. So the scene opens
    only once the camera is known granted. visionOS needs no Android grant.
  */
  useEffect(() => {
    let live = true;
    /*
      Either opening phase is a screen that has not run this yet. `preparing` is
      an eligible headset with the scene already up, `checking` is everything
      else on its way to `unsupported` — and anything further along is a
      lifecycle already in motion, which this must not restart.
    */
    const opening = useXrSession.getState().phase.kind;
    if (opening !== 'checking' && opening !== 'preparing') return;

    const eligibility = currentXrEligibility();
    if (eligibility !== 'eligible') {
      advance({ kind: 'unsupported', reason: eligibility });
      return;
    }

    /*
      STEP TWO: ASK THE RUNTIME WHAT IT ALREADY HAS, WITHOUT PROMPTING.

      `checkPermissions` is the non-prompting half of the pair, which is what
      makes the primer possible at all: a child who has already granted the
      camera on a previous lesson goes straight to their board, and one who has
      not reads why before the system dialog appears in front of them.

      IT NOW RUNS UNDER A SCENE THAT IS ALREADY MOUNTED, and that is the cost of
      opening directly. Granted — the overwhelmingly common case, because the
      camera is granted once and a lesson is not the first thing a headset is
      used for — is a no-op: `preparing → preparing` is not a move and `advance`
      drops it without a render. Not granted pulls the lifecycle back out to the
      primer, which unmounts the navigator; the child sees the scene for the
      fraction of a second the round trip takes, then the question. That is the
      wrong order for an ANSWER but the right one for a WAIT, and it is the only
      shape available: the runtime cannot be asked synchronously.

      A rejected check is treated as "not granted" rather than as an error.
      Fail closed, and the closed direction here is the primer — the one screen
      that explains itself.
    */
    // The visionOS mixed space requests world and accessory sensing through ARKit.
    // The AR camera permission check here belongs to the Quest/PICO AR scene.
    if (VISIONOS) {
      advance({ kind: 'preparing' });
      return;
    }
    void checkPermissions([...SPATIAL_PERMISSIONS]).then(
      (result) => {
        if (!live) return;
        const granted = spatialPermissionsGranted(result);
        if (granted) screen.setState({ spatialGranted: true });
        advance(granted ? { kind: 'preparing' } : { kind: 'permission-required' });
      },
      () => {
        if (live) advance({ kind: 'permission-required' });
      },
    );

    return () => {
      live = false;
    };
  }, [advance, screen]);

  /*
    THE CHILD SAID YES. This is the only line in the feature that can raise a
    system permission dialog, and it is reached only from a press on the primer.
  */
  const handleGrant = useCallback(() => {
    void requestRequiredPermissions([...SPATIAL_PERMISSIONS]).then(
      (result) => {
        const granted = spatialPermissionsGranted(result);
        if (granted) screen.setState({ spatialGranted: true });
        advance(granted ? { kind: 'preparing' } : { kind: 'unsupported', reason: 'permission-declined' });
      },
      () => advance({ kind: 'unsupported', reason: 'permission-declined' }),
    );
  }, [advance, screen]);

  /*
    AND "NOT NOW" ASKS THE HEADSET NOTHING AT ALL. It is a pop, not a denial:
    nothing is recorded as refused, no system dialog is raised, and pressing the
    door again later shows the same primer rather than a dead control. A child
    who is not sure is allowed to not be sure.
  */
  const handleDecline = useCallback(() => {
    advance({ kind: 'exiting' });
    onExit();
  }, [advance, onExit]);

  /*
    THE ENGINE IS READY WHEN IT SAYS SO, and only then is it handed the board.
    `attach` does the vendor's late-joiner order; a diff that reaches an engine
    with no editor is dropped with no error on either platform.

    Attaching does NOT depend on the lifecycle. The engine is mounted through
    every phase, including while the primer is up, so it may report `mounted`
    long before there is a scene — and the document should be in it by then
    rather than loaded at the moment the child starts looking.
  */
  const handleReady = useCallback(() => {
    screen.setState((s) => ({ engineGeneration: s.engineGeneration + 1 }));
  }, [screen]);

  /*
    ONE BIND ATTEMPT'S ANSWER, into the one place the scene can read it from.
    A refusal is not an error a child hears about — it selects the raster
    presentation, which is a board — so `reason` goes to the log for the next
    person and nowhere else.
  */
  const handleBound = useCallback((binding: BoardTextureBinding) => {
    useXrSession.getState().setBoardTextureBound(binding.bound);
    if (!binding.bound && __DEV__) {
      console.log(
        `[tutor-xr] the live board did not bind (${binding.reason ?? 'no reason'}) — drawing the raster instead`,
      );
    }
  }, []);
  useEffect(() => {
    if (!ready) return;
    const handle = engine.current;
    if (handle === null) return;
    active.engine = handle;
    const detach = session.attach({ id: PRESENTATION_ID, board: handle });
    const selection = useXrSession.getState();
    handle.setTool(selection.tool);
    handle.setInk(selection.ink);
    // A pending first raster may have found no engine; retry once attachment completes.
    bumpRevision();
    return () => {
      handle.injectPointer({ phase: 'cancel', x: 0, y: 0 });
      active.engine = null;
      detach();
    };
  }, [ready, session, engineGeneration, bumpRevision]);

  /*
    THE BOARD BECOMES DRAWABLE WHEN THE ENGINE AND THE SCENE ARE BOTH THERE,
    AND THIS WATCHES FOR EITHER ARRIVING LAST.

    It is a second effect, not a line in the one above, because the two orders
    are both real and only one of them was survivable as a single effect. The
    engine is a WebView that starts loading on mount, and the permission promise
    is a round trip through the runtime — so `mounted` routinely lands while the
    phase is still `checking`, where `ready` is not a legal move and the table
    correctly drops it. With the promotion welded to the attach effect, nothing
    would have re-run when permission finally resolved: the child would have got
    a board stuck on "Bringing your working over", with an engine behind it, for
    the rest of the session.

    Watching the phase as well as the engine is what makes both orders converge
    on the same state.

    This is also the ONLY move to `ready`. The renderer reporting good tracking
    is not readiness — see `handleTrackingUpdated` — because a board is drawable
    when there is an engine behind it, not when the room is in focus.
  */
  useEffect(() => {
    /*
      `readyOrInterrupted`, not a bare `ready`. The engine runs its first
      calibration the moment it reports an editor, which is routinely BEFORE
      the permission promise has resolved — and a failure that lands while the
      phase is still `checking` is dropped by the table, because `checking` has
      no move to `interrupted`. Promoting blind here would then hand the child a
      board the engine has already said it cannot map, with no sentence anywhere
      saying so. The verdict is read at the moment of the promotion instead.
    */
    if (ready && phase.kind === 'preparing') advance(readyOrInterrupted());
  }, [advance, phase.kind, ready]);

  const handleChange = useCallback(
    (diff: WhiteboardDiff, source: WhiteboardDiffSource) => {
      session.change(PRESENTATION_ID, diff, source);
      /*
        AND TELL THE SCENE THE DOCUMENT MOVED. `revision` is normally bumped by
        the document's own observer, which only exists when there is a server
        session. Without one the board still changes — the child is drawing —
        and nothing re-took the picture, so the centre panel froze on its first
        raster. The engine reporting a diff is the honest signal either way.
      */
      useXrSession.getState().bumpRevision();
    },
    [session],
  );

  /*
    THE ENGINE'S OWN VERDICT ON WHETHER INK LANDS WHERE THE RAY POINTED.

    `injectPointer`'s whole contract rests on one runtime fact this screen
    cannot see — the engine's camera is at its default, so the client space the
    pointer is written in and the page space the ink is stored in are the same
    space. The board measures it rather than assuming it: it draws a fixture,
    reads back what the engine recorded, and reports the drift. Every failure
    reason means the same thing here — `not-ready`, `no-surface`, `no-record`,
    `timeout` and `drift` all say the mapping is unproven — so they share one
    answer rather than five sentences a child would read the same way.

    A PUSH, NOT A PULL, AND THAT IS WHY THE PROMISE IS NOT AWAITED ANYWHERE.
    The runs that matter have no caller: the board calibrates itself when the
    engine mounts, and again after anything that could have moved the camera.
    A screen that only ever awaited `calibrate()` would learn about a broken
    mapping one stroke too late.

    INTERRUPTED, NEVER `unsupported`. The board is drawn, the document is
    intact, the child's work is where they left it, and the next probe can
    pass — so this is the state that keeps the paper on screen and says why it
    is not taking marks. `active.inkAligned` carries the same verdict to the two
    promotions that would otherwise clear it behind this handler's back.
  */
  const handleCalibration = useCallback(
    (result: WhiteboardCalibration) => {
      active.inkAligned = result.ok;
      if (!result.ok) {
        advance(INK_INTERRUPTED);
        return;
      }
      /* A pass only ends the interruption it caused. Tracking is the renderer's
         to clear: a board waiting for the room to come back does not become
         drawable because the engine measured its own mapping correctly. */
      const current = useXrSession.getState().phase;
      if (current.kind === 'interrupted' && current.reason === 'calibration-failed') {
        advance({ kind: 'ready' });
      }
    },
    [advance],
  );

  /*
    The engine reports the visible mark count. History belongs to Yjs so
    restoring a renderer cannot replace the learner's undo/redo availability.
  */
  const handleHistory = useCallback((history: WhiteboardHistory) => {
    useXrSession
      .getState()
      .setBoardHistory({ canUndo: session.doc.canUndo(), canRedo: session.doc.canRedo(), hasMarks: history.marks > 0 });
  }, [session]);

  /*
    WHAT IS ON SCREEN IS THE PHASE, AND THE RENDERER IS NOT ALWAYS PART OF IT.

    `preparing` onward mounts `ViroXRSceneNavigator`, which is the moment the
    headset goes immersive — and on an eligible headset `preparing` is where
    the store already is, so this branch is taken on the first render and there
    is no "before it" to sit through.

    The flat panel is what the screen falls BACK to rather than what it opens
    with: the primer when the runtime says the camera is not granted, and
    `unsupported` on a device that was never going to manage this. Both are
    questions asked ABOUT immersion and neither can honestly be asked from
    inside it, which is why answering one is worth unmounting a scene for.

    `exiting` keeps the navigator mounted for the frame between the press and
    the pop. Tearing the scene down first would black the headset out while the
    route is still there, which reads as a crash rather than as leaving.
  */
  const immersive =
    spatialGranted &&
    (phase.kind === 'preparing' ||
      phase.kind === 'ready' ||
      phase.kind === 'interrupted' ||
      phase.kind === 'exiting');

  /*
    THE BOARD IS PLACED FROM A SETTLED HEAD, NOT A CREDIBLE ONE — and the
    difference is a session that starts at the child's eyes versus one that
    starts wherever the headset happened to be while they were putting it on.

    Measured, both ways, on the PICO: the first credible pose of a session
    arrived at y = 0.90 m while the headset was still in the child's hands, was
    latched, and parked the whole composition at couch height — the third
    floor-level session in a row, each from a different way of trusting one
    early pose. A worn head is different from a handled one in exactly one
    observable: it holds still. So the poll samples the pose the camera event
    keeps fresh (`active.head`, via the moyo.3 renderer's
    `notifyCameraTransform`, with `getCameraOrientationAsync` as the pull for
    older builds), and places when two samples 400 ms apart agree — under
    20 cm of travel and under ~25° of turn. Unbounded while the scene is up,
    because a child can fidget for as long as they like; the interval dies
    with the route.
  */
  useEffect(() => {
    if (!immersive) return;
    let previous: XrHeadPose | null = null;
    let placed = false;
    const timer = setInterval(() => {
      if (placed) {
        clearInterval(timer);
        return;
      }
      /* Pull as well as read: on a renderer without the camera event this is
         the only source, and on one with it this is a no-op refresh. */
      if (active.head === null) {
        void placeFromHead().then(() => undefined);
        return;
      }
      const current = active.head;
      if (previous !== null) {
        const [px, py, pz] = previous.position;
        const [cx, cy, cz] = current.position;
        const travel = Math.hypot(cx - px, cy - py, cz - pz);
        const turn =
          previous.forward[0] * current.forward[0] +
          previous.forward[1] * current.forward[1] +
          previous.forward[2] * current.forward[2];
        if (travel < 0.2 && turn > 0.9) {
          placed = true;
          if (__DEV__) console.log('[tutor-xr] placing from settled pose', current.position);
          useXrSession.getState().setPlacement(placeInFrontOf(current, BOARD_PLACE));
          clearInterval(timer);
          return;
        }
      }
      previous = current;
    }, 400);
    return () => clearInterval(timer);
  }, [immersive]);

  return (
    <View style={styles.root}>
      {immersive ? (
        <ViroXRSceneNavigator
          initialScene={INITIAL_SCENE}
          handTrackingEnabled
          /*
            ALL THREE POST-PROCESS PASSES OFF, not just HDR.

            The vendor documents `hdrEnabled={false}` for passthrough because the
            HDR path renders to an intermediate target and forces an opaque final
            composite. Bloom and PBR sit on that same path, and the Danger Room
            scene — the one Quest/PICO scene in these repos that is known to
            composite correctly — turns off all three. Leaving two of them on is
            not a smaller version of the fix; it is the same opaque composite by
            another route.
          */
          hdrEnabled={false}
          bloomEnabled={false}
          pbrEnabled={false}
          /*
            Asked for explicitly rather than relied on. The package auto-enables
            passthrough when an AR scene mounts ON QUEST; that is Meta-path code,
            and this app's headset is a PICO. The Danger Room navigator passes it
            outright for the same reason, and it is a no-op on the immersive
            branch, which has no real room in it to show.
          */
          passthroughEnabled
          /*
            Floor origin, so y = 0 is the real floor. The default "eye" origin
            put Natalie's feet (placed at y = 0) at eye level on a Quest 3S —
            measured: eye Y ≈ 0, floor 1.05 m below. Panels place off the head
            pose either way, so only the floor-standing things move.
          */
          trackingOrigin="floor"

          onExitViro={handleExit}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <XrGate
          phase={phase}
          ageBand={ageBand}
          onGrant={handleGrant}
          onDecline={handleDecline}
          onExit={handleExit}
        />
      )}
      {/*
        The engine. Off-screen rather than hidden, at the pixel size the ink is
        rendered from — see this file's header.

        IT IS MOUNTED THROUGH EVERY PHASE, INCLUDING THE PRIMER. A WebView takes
        a visible fraction of a second to load its page and report `mounted`,
        and that fraction is free while a child is reading why the camera is
        needed. Started after the answer instead, it would be spent staring at
        blank paper in space.
      */}
      {/*
        THE HOST IS WHERE THE RENDERER REACHES THE ENGINE. It is a plain `View`
        until `MoyoBoardTexture` binds; bound, the same WebView is re-parented
        into the sink `AndroidViewTexture` draws from, without reloading the
        page or dropping the stroke in progress. Unbound — iOS, a binary without
        the module, no renderer in this window — it stays exactly the parked
        box the raster presentation has always used.

        `live` WAITS FOR `ready`, and that is the engine's own event rather than
        a delay: `preparing → ready` is the board reporting it has an editor, so
        the navigator has been mounted for at least that long and the page it
        hands over is a loaded one.

        THE BOARD ONLY, NOT `Whiteboard`. The tray belongs to the 2D pane; in
        here the controls are the rail in the scene. Textured, a tray would be
        drawn ON the child's paper and would push every page coordinate a tray's
        height away from the ray that produced it — the pointer scale is
        `boardSurfacePixels`, and that has to be the page and nothing else.
      */}
      <BoardTextureHost
        style={styles.engine}
        material={XR_MATERIAL.boardLive}
        pageWidth={boardSurfacePixels.width}
        pageHeight={boardSurfacePixels.height}
        live={ready && immersive && !drawnBoard}
        onBound={handleBound}
      >
        <WhiteboardBoard
          offscreen
          ref={engine}
          history={session.doc}
          onChange={handleChange}
          onReady={handleReady}
          onCalibration={handleCalibration}
          onHistory={handleHistory}
        />
      </BoardTextureHost>
      {penConnection.dialog}
      {boardExport.feedback}
    </View>
  );
}

/**
 * THE FLAT PANEL THAT COMES BEFORE THE ROOM — the check, the primer, and the
 * three ways this cannot work.
 *
 * ON A HEADSET THIS IS NOT A COMPROMISE. The app runs as a 2D panel until the
 * navigator takes the display, so every one of these renders in the place a
 * child is already reading from, in the medium the headset itself uses for
 * consent.
 */
function XrGate({
  phase,
  ageBand,
  onGrant,
  onDecline,
  onExit,
}: {
  phase: XrPhase;
  ageBand: TutorXrScreenProps['ageBand'];
  onGrant: () => void;
  onDecline: () => void;
  onExit: () => void;
}) {
  const size = buttonSizeForBand(ageBand);

  if (phase.kind === 'permission-required') {
    return (
      <UiView className="flex-1 justify-center bg-surface gap-stack p-inset">
        <Text variant="heading">Your board needs the camera</Text>
        {/* WHY, first and in one sentence. A primer that leads with the
            permission rather than the reason is a dialog with extra steps. */}
        <Text variant="body">
          The headset uses its cameras to see your room, so your paper can stand in front of you
          instead of floating in the dark.
        </Text>
        {/* ON-DEVICE VS OFF-DEVICE, said as two facts rather than as a
            reassurance. A child and a guardian reading over their shoulder need
            to know which of these two things happens to the picture. */}
        <Text variant="body">
          What the cameras see stays on this headset. It is not sent anywhere, and it is not saved
          or recorded.
        </Text>
        <Text variant="body">
          The only thing that leaves is a board you press Ask on. That goes to Natalie as a picture,
          the same as sending a photo of your paper.
        </Text>
        {/*
          TWO DOORS OF THE SAME WEIGHT. Same variant, same size, side by side —
          a primer that styles the yes as the primary action and the no as a
          text link has asked a question it already answered.
        */}
        <UiView className="flex-row flex-wrap gap-group">
          <Button
            title="Turn on the camera"
            variant="outline"
            size={size}
            onPress={onGrant}
            aria-label="Turn on the camera and open the spatial board"
          />
          <Button
            title="Not now"
            variant="outline"
            size={size}
            onPress={onDecline}
            aria-label="Not now — go back to the normal board"
          />
        </UiView>
        <Text variant="caption" tone="muted">
          Not now takes you back to your normal board, with everything you have written.
        </Text>
      </UiView>
    );
  }

  if (phase.kind === 'unsupported') {
    const copy = UNSUPPORTED_COPY[phase.reason];
    return (
      <UiView className="flex-1 justify-center bg-surface gap-stack p-inset">
        <Text variant="heading">{copy.heading}</Text>
        <Text variant="body">{copy.body}</Text>
        <Button
          title="Back to my board"
          variant="outline"
          size={size}
          onPress={onExit}
          aria-label="Back to my board"
        />
      </UiView>
    );
  }

  /*
    `checking`. Words rather than a bare spinner, for the reason the lazy
    loader's fallback already gives: this is the one moment a child is looking
    at nothing and does not know whether their working survived the trip.
  */
  return (
    <UiView className="flex-1 items-center justify-center bg-surface gap-stack p-inset">
      <Text variant="body">Checking what this headset can do…</Text>
      <Text variant="caption" tone="muted">
        Your working is saved. Nothing is lost if you go back.
      </Text>
    </UiView>
  );
}

/**
 * The three ways a spatial board does not open, each with its own answer.
 *
 * Every one of them names where the work IS, because that is the only thing the
 * child actually needs from this screen. None of them asks the child to fix
 * anything they cannot fix: a build without the renderer and a device that is
 * not a headset are both nobody's fault and nothing to act on.
 */
const UNSUPPORTED_COPY: Record<
  Extract<XrPhase, { kind: 'unsupported' }>['reason'],
  { heading: string; body: string }
> = {
  'no-xr-runtime': {
    heading: 'This app cannot open a board in space',
    body: 'This version was not built for a headset. Your board is on the normal tutor screen, with everything you have written.',
  },
  'device-not-eligible': {
    heading: 'The spatial board needs a headset',
    body: 'This device cannot show your paper in the room. Your board is on the normal tutor screen, with everything you have written.',
  },
  'permission-declined': {
    heading: 'The camera stayed off',
    body: 'Without it the headset cannot see your room, so the board has nowhere to stand. You can turn it on in the headset settings whenever you like. Your board is on the normal screen, with everything you have written.',
  },
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: XR_COLOR.void },
  engine: {
    position: 'absolute',
    /*
      Parked, not hidden. `display: none` tears the WebView's surface down and
      the engine restarts; moved aside it keeps its editor, its camera and the
      stroke in progress.
    */
    left: -boardSurfacePixels.width - spatialSpacing.md,
    top: 0,
    width: boardSurfacePixels.width,
    height: boardSurfacePixels.height,
    opacity: 0,
  },
});
