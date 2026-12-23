'use client';
// The drawing surface on Skia: QuickDraw's own editor, with no WebView.
//
// THE SAME ENGINE, NOT A SECOND ONE. `whiteboard-board.native.tsx` explains why
// a separate Skia renderer was refused. The fork answers that by running core's
// `Editor` here and recording its drawing into Skia, so records, tools and
// undo are the ones the web board has.
//
// `offscreen` IS THE HEADSET'S. The paper there is a picture and live strokes in
// the scene, so this board is input and document only and records no frames.
// SOT: packages/ui/whiteboard-skia-handle.ts · packages/ui/whiteboard-engine.native.ts
// SOT-KEYWORDS: whiteboard board native skia canvas quickdraw offscreen spatial no webview

import { forwardRef, useCallback, useEffect, useImperativeHandle } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QuickDrawNativeCanvas, createQuickDrawNativeStore } from '@quickdrawjs/react-native-native';
import { useInstanceStore, useStore } from './use-instance-store.ts';
import { createSkiaWhiteboardHandle, listenToSkiaWhiteboard } from './whiteboard-skia-handle.ts';
import { WHITEBOARD_OPENING_INK, type WhiteboardBoardProps, type WhiteboardHandle } from './whiteboard.types.ts';

const FILL = { flex: 1 } as const;

/** One mount's editor, and what its callbacks read at call time. */
function createBoard(initial: WhiteboardBoardProps) {
  /* Light and ruled, like the WebView page. See `whiteboard.types.ts`. */
  const board = createQuickDrawNativeStore({ theme: 'light', grid: 'lines', color: WHITEBOARD_OPENING_INK });
  let props = initial;
  let size: { width: number; height: number } | null = null;
  const handle = createSkiaWhiteboardHandle(board, () => props.history, () => size);
  /* Only for a caller that listens: a finger's board has nothing to measure. */
  const calibrate = () => {
    if (props.onCalibration) void handle.calibrate().then((result) => props.onCalibration?.(result));
  };
  return {
    board,
    handle,
    setProps(next: WhiteboardBoardProps) { props = next; },
    setSize(next: { width: number; height: number }) { size = next; calibrate(); },
    listen() {
      const stop = listenToSkiaWhiteboard(board, () => props);
      const stopCamera = board.getState().editor.on('camera', calibrate);
      props.onReady?.();
      return () => { stopCamera(); stop(); };
    },
  };
}

/*
  ONE EDITOR FOR THE LIFE OF THE MOUNT, AND NO DISPOSE IN THE CLEANUP. React
  runs a cleanup between the halves of a development double-mount, and an editor
  destroyed there would be the one the second half draws with. It holds nothing
  outside itself, so it goes when the component does.
*/
export const SkiaWhiteboardBoard = forwardRef<WhiteboardHandle, WhiteboardBoardProps>(
  function SkiaWhiteboardBoard(props, ref) {
    const { board, handle, setProps, setSize, listen } = useStore(useInstanceStore(() => createBoard(props)));

    useImperativeHandle(ref, () => handle, [handle]);
    useEffect(() => { setProps(props); });
    useEffect(() => listen(), [listen]);
    const measure = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => {
      setSize({ width: layout.width, height: layout.height });
    }, [setSize]);

    /*
      ITS OWN GESTURE ROOT, because a phone opens the board in a `Modal`
      (`WhiteboardSheet`). On Android that is a second window, which the app's
      root does not reach, and a board there would ignore every finger.
    */
    return (
      <GestureHandlerRootView style={FILL} onLayout={measure}>
        {props.offscreen ? null : <QuickDrawNativeCanvas store={board} watermark={false} style={FILL} />}
      </GestureHandlerRootView>
    );
  },
);
