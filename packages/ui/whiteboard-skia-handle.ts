// The kit's board handle over QuickDraw's native editor.
//
// NO BRIDGE, SO MOST OF THE WEBVIEW FORK HAS NO COUNTERPART HERE. The editor is
// an object in this runtime: verbs are calls, an injected pointer reaches the
// tool in the same turn, and nothing is queued, batched or parsed.
//
// NO REACT AND NO SKIA IN THIS FILE, which is what lets a test drive the real
// editor against the real Yjs document (`board-skia-engine.integration.ts`).
// SOT: packages/ui/whiteboard-board-skia.native.tsx · packages/ui/whiteboard.types.ts
// SOT-KEYWORDS: whiteboard handle skia native editor adapter inject pointer calibrate history

import type { Diff, Snapshot } from '@quickdrawjs/core';
import type { NativePointer, QuickDrawNativeStore } from '@quickdrawjs/react-native-native';
import {
  WHITEBOARD_CALIBRATION_FIXTURE,
  WHITEBOARD_CALIBRATION_TOLERANCE_PX,
  whiteboardPageDrift,
  whiteboardPagePoint,
} from './whiteboard.types.ts';
import type {
  WhiteboardBoardProps,
  WhiteboardCalibration,
  WhiteboardHandle,
  WhiteboardHistoryOwner,
  WhiteboardPointerSample,
} from './whiteboard.types.ts';

/** Constant across a gesture: the editor tells fingers apart by this id. */
const INJECTED_POINTER_ID = 1;

type Size = { readonly width: number; readonly height: number };

/**
 * Whether ink lands where a ray points, asked of the editor's own camera.
 *
 * The WebView fork draws a probe stroke because a page cannot be asked. Here
 * the transform the editor applies to a pointer is a function call.
 */
function measure(board: QuickDrawNativeStore, size: Size | null): WhiteboardCalibration {
  if (size === null || size.width < 1 || size.height < 1) {
    return { ok: false, reason: 'no-surface', worst: null, points: [] };
  }
  const { editor } = board.getState();
  const points = WHITEBOARD_CALIBRATION_FIXTURE.map(([u, v]) => {
    const expected = whiteboardPagePoint(u, v, size);
    const actual = editor.screenToPage(u * size.width, v * size.height);
    return { u, v, expected, actual, drift: whiteboardPageDrift(expected, actual) };
  });
  const worst = Math.max(...points.map((point) => point.drift));
  return worst <= WHITEBOARD_CALIBRATION_TOLERANCE_PX
    ? { ok: true, worst, points }
    : { ok: false, reason: 'drift', worst, points };
}

export function createSkiaWhiteboardHandle(
  board: QuickDrawNativeStore,
  /** Read at call time: the owner is a prop and can change under the handle. */
  owner: () => WhiteboardHistoryOwner | undefined,
  size: () => Size | null,
): WhiteboardHandle & { calibrate(): Promise<WhiteboardCalibration> } {
  const { editor, document } = board.getState();

  const injectPointer = ({ phase, x, y, pressure }: WhiteboardPointerSample) => {
    const pointer: NativePointer = { id: INJECTED_POINTER_ID, kind: 'pen', x, y, pressure };
    switch (phase) {
      case 'begin': return editor.pointerDown(pointer);
      case 'move': return editor.pointerMove(pointer);
      case 'end': return void editor.pointerUp(pointer);
      /*
        THE SESSION GOES FIRST. A cancelled lift alone commits the line, the
        same as in the browser engine; cancelling the session takes it back.
      */
      case 'cancel':
        editor._cancelSession();
        editor.pointerUp(pointer, true);
    }
  };

  return {
    exportPng: async ({ scale = 2, page } = {}) =>
      editor.exportPng({ background: true, scale, bounds: page && { x: 0, y: 0, w: page.width, h: page.height } }),
    getSnapshot: async () => document.getSnapshot(),
    applyDiff: (diff) => document.applyDiff({ added: {}, removed: {}, updated: {}, ...diff } as Diff, 'remote'),
    loadSnapshot: (snapshot) => board.getState().loadSnapshot(snapshot as Snapshot),
    setTool: (tool) => board.getState().setTool(tool),
    setInk: (ink) => board.getState().setColor(ink),
    undo: () => (owner() ?? board.getState()).undo(),
    redo: () => (owner() ?? board.getState()).redo(),
    injectPointer,
    clear: () => board.getState().clear(),
    calibrate: async () => measure(board, size()),
  };
}

/**
 * Forwards what the editor does to the board's callbacks; returns the way out.
 *
 * `props` is a reader, so a re-render never re-wires the editor.
 */
export function listenToSkiaWhiteboard(
  board: QuickDrawNativeStore,
  props: () => Pick<WhiteboardBoardProps, 'history' | 'onChange' | 'onHistory'>,
): () => void {
  const { editor, document } = board.getState();
  /* The owner that saw the gesture begin is the one that hears it end. */
  let gesture: WhiteboardHistoryOwner | null = null;
  const report = () => props().onHistory?.({
    canUndo: document.canUndo, canRedo: document.canRedo, marks: document.size,
  });
  const stops = [
    document.listen((diff, source) => props().onChange?.(diff, source)),
    document.listenHistory(report),
    editor.on('gesturestart', () => {
      gesture = props().history ?? null;
      gesture?.beginGesture?.();
    }),
    editor.on('gestureend', () => {
      gesture?.endGesture?.();
      gesture = null;
    }),
  ];
  report();
  return () => {
    /* Leaving mid-stroke keeps what was drawn, as the WebView board does. */
    for (const id of [...editor.touching]) editor.pointerUp({ id, kind: 'pen', x: 0, y: 0 });
    for (const stop of stops) stop();
  };
}
