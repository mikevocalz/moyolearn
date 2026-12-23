'use client';
// The drawing surface itself — web. Quickdraw's engine, mounted into a div.
//
// `hideUi`: the stock dock is eleven tools wide and its buttons are 32px, which
// is under the WCAG 2.2 floor of 44 and a long way under this product's K–2
// target of 72. `Whiteboard` draws the controls instead, at the age band's own
// size and in the kit's chrome. `watermark` goes for the same reason doc 37
// bans upsell on a learner surface: nothing on a child's screen advertises.
//
// The ref adaption is the whole job. Quickdraw's web ref exposes the live
// `Editor`; the native one exposes an async bridge over a WebView. Neither is
// the kit's shape, so both are flattened to `WhiteboardHandle` and callers
// never learn which one they got.
//
// The stylesheet is imported here rather than in an app's globals because it is
// not decoration: `.qd-root` is `position: relative` and `.qd-canvas` is
// `position: absolute; inset: 0`, so without it the canvas has no box and the
// board renders as a zero-height strip. Only this fork is ever resolved on web,
// so Metro never sees the import.
// SOT: packages/ui/whiteboard.types.ts · https://tryquickdraw.com/docs/theming/
// SOT-KEYWORDS: whiteboard board web quickdraw editor canvas fork drawing surface

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { Quickdraw, type QuickdrawRef, type Snapshot } from '@quickdrawjs/react';
import '@quickdrawjs/core/quickdraw.css';
import { handleWhiteboardHistoryKey, createWhiteboardGestureHistory } from './whiteboard-history.ts';
import { WHITEBOARD_OPENING_INK } from './whiteboard.types.ts';
import type { WhiteboardBoardProps, WhiteboardExportOptions, WhiteboardHandle } from './whiteboard.types.ts';

export const WhiteboardBoard = forwardRef<WhiteboardHandle, WhiteboardBoardProps>(
  function WhiteboardBoard({ snapshot, history, onChange, onReady, onHistory }, ref) {
    const board = useRef<QuickdrawRef>(null);
    /*
      The engine's history listener is installed once at `onMount`, but the
      callback prop may be a different function every render — keep the LATEST
      one behind a ref so the engine never holds a stale closure.
    */
    const historyCommands = useRef(history);
    useEffect(() => {
      historyCommands.current = history;
    }, [history]);
    const shortcutStop = useRef<(() => void) | null>(null);
    useEffect(() => () => shortcutStop.current?.(), []);
    const historyListener = useRef(onHistory);
    const historyStop = useRef<(() => void) | null>(null);
    useEffect(() => {
      historyListener.current = onHistory;
    }, [onHistory]);
    useEffect(() => () => historyStop.current?.(), []);

    /*
      A blob, not a data URL. `exportImage` is the browser-side call and it
      answers in the browser's currency; the handle promises a data URL because
      that is the one form BOTH platforms can produce and the one the capture
      pipeline already reads — `photograph-for-model.web` decodes it straight
      into an `Image`. `FileReader` is the conversion the platform already has,
      so nothing is hand-rolled for it.
    */
    const exportPng = useCallback(async ({ scale = 2, page }: WhiteboardExportOptions = {}): Promise<string | null> => {
      const editor = board.current?.editor;
      if (!editor) return null;
      /*
        `background: true` keeps the paper. A transparent PNG of black ink is
        black-on-black the moment anything composites it onto a dark surface,
        and the model would be handed a picture of nothing.

        `scale: 2` because the reader downstream is an OCR pass, not an eye: a
        1× export of a 300dp pane is roughly 300px of handwriting, which is
        under what CRAFT reliably segments. Two is the vendor's own example and
        stays well inside `photograph-for-model`'s 1568px ceiling.

        It is the DEFAULT rather than the rule: a caller rendering the export
        for a person instead of a recogniser says so (`whiteboard.types.ts`).
      */
      const blob = await editor.exportImage({
        background: true, scale, bounds: page && { x: 0, y: 0, w: page.width, h: page.height },
      });
      if (!blob) return null;
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        exportPng,
        getSnapshot: async () => board.current?.editor?.store.getSnapshot() ?? null,
        applyDiff: (diff) => board.current?.editor?.store.applyDiff(diff as never, 'remote'),
        /* `'remote'` keeps the load out of the learner's undo history — a
           restore is not something they should be able to undo their way out
           of, which is the vendor's own note on this call. */
        loadSnapshot: (next) => board.current?.editor?.store.loadSnapshot(next as never, 'remote'),
        setTool: (tool) => board.current?.editor?.setTool(tool),
        setInk: (colour) => board.current?.editor?.setStyle('color', colour),
        undo: () => history ? history.undo() : board.current?.editor?.store.undo(),
      redo: () => history ? history.redo() : board.current?.editor?.store.redo(),
      /*
        THE SAME VERB, AND ON THIS SIDE IT IS A REAL DOM EVENT rather than a
        string of script. The engine is in this document, so the board's own
        canvas is reachable and a synthesised `PointerEvent` goes straight at
        it — no bridge, no queue, the same client-space contract.

        It exists on web because the contract has to be ONE shape: the spatial
        screen is native-only today, and a handle whose verb set changes per
        platform is a handle every caller has to branch on. A web caller that
        drives it gets the same behaviour rather than a silent no-op.
      */
      injectPointer: (sample) => {
        const host = board.current?.editor?.container;
        if (!host) return;
        const type =
          sample.phase === 'begin'
            ? 'pointerdown'
            : sample.phase === 'move'
              ? 'pointermove'
              : sample.phase === 'end'
                ? 'pointerup'
                : 'pointercancel';
        /*
          EVERY PHASE AT THE CONTAINER, INCLUDING THE ONES AFTER `begin`. The
          engine binds `pointerdown`, `pointermove`, `pointerup` and
          `pointercancel` in one place — `Editor._bind`, all four onto
          `this.container` — and registers nothing on `window` or `document`. An
          event dispatched at `window` is delivered to `window`: propagation
          descends to a node's ancestors, never from `window` down into the
          document, so a move sent there reached no listener and the stroke
          froze at its first point. The native fork had the same bug and was
          fixed the same way. The engine subtracts the container's own rect
          itself, so a point past the edge stays a coordinate rather than
          becoming a lost event.
        */
        host.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            pointerType: 'pen',
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            composed: true,
            clientX: sample.x,
            clientY: sample.y,
            buttons: sample.phase === 'begin' || sample.phase === 'move' ? 1 : 0,
            ...(sample.pressure === undefined ? {} : { pressure: sample.pressure }),
          }),
        );
      },
        clear: () => board.current?.editor?.clearBoard(),
      }),
      [exportPng, history],
    );

    return (
      <Quickdraw
        ref={board}
        /* Light in both schemes — see the note in `whiteboard.types.ts`. The
           export is read by a recogniser and by a vision model, and both want
           dark ink on light paper. */
        theme="light"
        /* Ruled paper, not a blank field: a child lining up a column of
           addition needs something to line it up against, and ruled is the
           backdrop arithmetic is done on everywhere else in their life. */
        grid="lines"
        hideUi
        watermark={false}
        snapshot={snapshot as Snapshot | undefined}
        /* Both sources go up. The document needs every change; the CALLER
           decides what "the learner has started" means, because a restored
           board is drawn on and is nobody's work this session. */
        onChange={(diff, source) => onChange?.(diff, source)}
        onMount={(editor) => {
          editor.setStyle('color', WHITEBOARD_OPENING_INK);
          onReady?.();
          shortcutStop.current?.();
          const onKeyDown = (event: KeyboardEvent) => {
            handleWhiteboardHistoryKey(event, historyCommands.current);
          };
          const gestures = createWhiteboardGestureHistory(() => historyCommands.current);
          const begin = (event: PointerEvent) => gestures.begin(event);
          const end = (event: PointerEvent) => gestures.end(event);
          editor.container.addEventListener('keydown', onKeyDown, true);
          editor.container.addEventListener('pointerdown', begin, true);
          editor.container.addEventListener('pointerup', end, true);
          editor.container.addEventListener('pointercancel', end, true);
          shortcutStop.current = () => {
            editor.container.removeEventListener('keydown', onKeyDown, true);
            editor.container.removeEventListener('pointerdown', begin, true);
            editor.container.removeEventListener('pointerup', end, true);
            editor.container.removeEventListener('pointercancel', end, true);
            gestures.dispose();
          };
          /*
            Undo/redo availability, same as the native fork's `moyo:history`
            posts — except here the editor is in this document, so the
            subscription is a function call instead of a WebView bridge. One
            report now for the resting state, then one per history change —
            including gesture-batch ends that emit no diff.
          */
          const report = () =>
            historyListener.current?.({
              canUndo: editor.store.canUndo,
              canRedo: editor.store.canRedo,
              marks: editor.store.size,
            });
          historyStop.current?.();
          historyStop.current = editor.store.listenHistory(report);
          report();
        }}
        style={{ width: '100%', height: '100%' }}
      />
    );
  },
);
