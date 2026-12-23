// QuickDraw's native editor, the kit's handle over it, and the real Yjs board.
//
// This is the pairing a child draws through on a phone, a tablet and a headset
// once the WebView is gone. Only the pixels are missing: Skia needs a device.
// SOT: packages/ui/whiteboard-skia-handle.ts · board-session.ts · board-doc.ts
// SOT-KEYWORDS: board skia engine integration quickdraw native editor yjs undo erase peer cancel

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ShapeRecord } from '@quickdrawjs/core';
import { createQuickDrawNativeStore } from '@quickdrawjs/react-native-native/store';
import { createSkiaWhiteboardHandle, listenToSkiaWhiteboard } from '../../../ui/whiteboard-skia-handle.ts';
import { strokeOf } from '../../../ui/xr/stroke-of.ts';
import type { WhiteboardHistory } from '@acme/ui';
import { acquireBoardSession, disposeBoardSession, type BoardPersistence } from './board-session.ts';
import { createBoardDoc } from './board-doc.ts';
import { boardInkOutline } from './board-ink-outline.ts';

// React Native provides these; Node does not.
Object.assign(globalThis, {
  requestAnimationFrame: (run: (ms: number) => void) => setTimeout(() => run(performance.now()), 0),
  cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
});

const WIDTH = 1400;
const HEIGHT = 1960;
const nowhere: BoardPersistence = {
  readLocal: () => null, writeLocal: () => undefined, fetchRemote: async () => null, pushRemote: async () => undefined,
};

let opened = 0;
function open() {
  opened += 1;
  const key = `skia-${opened}`;
  const session = acquireBoardSession(key, nowhere);
  const board = createQuickDrawNativeStore({ theme: 'light', grid: 'lines' });
  const history: WhiteboardHistory[] = [];
  const handle = createSkiaWhiteboardHandle(board, () => session.doc, () => ({ width: WIDTH, height: HEIGHT }));
  const stop = listenToSkiaWhiteboard(board, () => ({
    history: session.doc,
    onChange: (diff, source) => session.change('tablet', diff, source),
    onHistory: (next) => history.push(next),
  }));
  session.attach({ id: 'tablet', board: handle });
  const records = (from: { document: { store: Record<string, unknown> } }) =>
    Object.values(from.document.store).filter((r): r is ShapeRecord => (r as ShapeRecord).typeName === 'shape');
  type Store = Parameters<typeof records>[0];
  return {
    session, board, handle, history,
    saved: () => records(session.doc.snapshot() as Store),
    /** The document and the editor hold the same board, or this throws. */
    agree() {
      const byId = (a: ShapeRecord, b: ShapeRecord) => a.id.localeCompare(b.id);
      const drawn = records(board.getState().document.getSnapshot() as unknown as Store);
      assert.deepEqual([...drawn].sort(byId), [...this.saved()].sort(byId));
      return drawn.length;
    },
    draw(from: [number, number], to: [number, number], end: 'end' | 'cancel' = 'end') {
      const at = (t: number) => ({
        x: (from[0] + (to[0] - from[0]) * t) * WIDTH, y: (from[1] + (to[1] - from[1]) * t) * HEIGHT, pressure: 0.6,
      });
      handle.injectPointer({ phase: 'begin', ...at(0) });
      for (let i = 1; i <= 20; i += 1) handle.injectPointer({ phase: 'move', ...at(i / 20) });
      handle.injectPointer({ phase: end, ...at(1) });
    },
    close() { stop(); disposeBoardSession(key); },
  };
}

test('ink is saved where the ray pointed', () => {
  const b = open();
  b.draw([0.25, 0.3], [0.7, 0.8]);
  assert.equal(b.agree(), 1);
  const record = b.saved()[0];
  assert.ok(record);
  const line = strokeOf(record.id, record);
  const [first, last] = [line?.points.at(0), line?.points.at(-1)];
  assert.ok(first && last);
  assert.ok(Math.abs(first.x - 0.25 * WIDTH) < 1 && Math.abs(first.y - 0.3 * HEIGHT) < 1);
  assert.ok(Math.abs(last.x - 0.7 * WIDTH) < 1 && Math.abs(last.y - 0.8 * HEIGHT) < 1);
  assert.ok((boardInkOutline(record)?.length ?? 0) > 0);
  b.close();
});

test('each stroke is one undo step, however quickly the next one follows', () => {
  const b = open();
  b.draw([0.1, 0.1], [0.3, 0.1]);
  b.draw([0.1, 0.2], [0.3, 0.2]);
  b.handle.undo();
  assert.equal(b.agree(), 1);
  b.handle.undo();
  assert.equal(b.agree(), 0);
  b.handle.redo();
  b.handle.redo();
  assert.equal(b.agree(), 2);
  b.close();
});

test('the eraser takes what it crosses, and undo puts it back', () => {
  const b = open();
  b.draw([0.1, 0.5], [0.9, 0.5]);
  b.draw([0.1, 0.9], [0.9, 0.9]);
  b.handle.setTool('eraser');
  b.draw([0.5, 0.4], [0.5, 0.6]);
  assert.equal(b.agree(), 1);
  b.handle.undo();
  assert.equal(b.agree(), 2);
  b.close();
});

test('a stroke cut short by lost tracking leaves no ink, and undo skips past it', () => {
  const b = open();
  b.draw([0.2, 0.8], [0.6, 0.8]);
  b.draw([0.2, 0.2], [0.6, 0.6], 'cancel');
  assert.equal(b.agree(), 1);
  b.handle.undo();
  assert.equal(b.agree(), 0);
  b.close();
});

test('a classmate\'s stroke arrives, even mid-stroke, and undo leaves it alone', () => {
  const b = open();
  const peer = createBoardDoc();
  b.handle.injectPointer({ phase: 'begin', x: 100, y: 100 });
  b.handle.injectPointer({ phase: 'move', x: 200, y: 200 });
  peer.merge(b.session.doc.encode(), 'restore');
  peer.applyDiff({ added: { peer: {
    id: 'peer', typeName: 'shape', type: 'draw', x: 5, y: 5, rot: 0, z: 9,
    props: { pts: [0, 0, 0.5, 9, 9, 0.5], color: 'red', size: 'm', dash: 'draw', done: true, opacity: 1 },
  } } }, 'local');
  b.session.doc.merge(peer.encode(), 'remote');
  b.handle.injectPointer({ phase: 'move', x: 300, y: 300 });
  b.handle.injectPointer({ phase: 'end', x: 300, y: 300 });
  assert.equal(b.agree(), 2);
  b.handle.undo();
  assert.deepEqual(b.saved().map((r) => r.id), ['peer']);
  b.agree();
  b.close();
});

test('clear, colour and highlighter reach the document', () => {
  const b = open();
  b.handle.setInk('blue');
  b.handle.setTool('highlight');
  b.draw([0.1, 0.1], [0.5, 0.1]);
  assert.equal(b.saved()[0]?.type, 'highlight');
  assert.equal(b.saved()[0]?.props.color, 'blue');
  assert.equal(b.history.at(-1)?.marks, 1);
  b.handle.clear();
  assert.equal(b.agree(), 0);
  assert.equal(b.history.at(-1)?.marks, 0);
  b.handle.undo();
  assert.equal(b.agree(), 1);
  b.close();
});

test('calibration passes at rest and says so when the camera has moved', async () => {
  const b = open();
  assert.equal((await b.handle.calibrate()).ok, true);
  b.board.getState().editor.pan(40, 0);
  const moved = await b.handle.calibrate();
  assert.equal(moved.ok, false);
  assert.equal(!moved.ok && moved.reason, 'drift');
  b.close();
});

test('leaving mid-stroke keeps the stroke and closes its undo step', () => {
  const b = open();
  b.handle.injectPointer({ phase: 'begin', x: 100, y: 100 });
  b.handle.injectPointer({ phase: 'move', x: 300, y: 300 });
  b.close();
  assert.equal(b.board.getState().editor.session, null);
  assert.equal(b.board.getState().document.canUndo, true);
});
