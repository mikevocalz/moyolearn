// The gate opens once, for the right reason, and never closes on a child.
// SOT: ./xr-room.store.ts
// SOT-KEYWORDS: xr room store gate test natalie retry reload expand

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { roomIsReady, useXrRoom } from './xr-room.store.ts';

const room = () => useXrRoom.getState();
const settled = async (promise: Promise<void>) =>
  Promise.race([promise.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5))]);

beforeEach(() => room().enter());

test('the room waits for Natalie and for the lesson', async () => {
  assert.equal(roomIsReady(room()), false);
  room().setNatalie('ready');
  assert.equal(roomIsReady(room()), false);
  room().settleLesson();
  assert.equal(roomIsReady(room()), true);
  assert.equal(await settled(room().gate), false);
  room().openRoom();
  assert.equal(await settled(room().gate), true);
});

test('one failed load is retried quietly, the second opens without her', () => {
  room().setNatalie('failed');
  assert.deepEqual([room().natalie, room().attempt], ['loading', 1]);
  room().setNatalie('failed');
  assert.equal(room().natalie, 'failed');
  room().settleLesson();
  assert.equal(roomIsReady(room()), true);
});

test('reloading her later keeps the same open gate', async () => {
  room().setNatalie('failed');
  room().setNatalie('failed');
  room().openRoom();
  const { gate, attempt } = room();
  room().reloadNatalie();
  assert.equal(room().open, true);
  assert.equal(room().gate, gate);
  assert.equal(room().attempt, attempt + 1);
  room().setNatalie('failed');
  assert.equal(room().natalie, 'failed');
  assert.equal(await settled(gate), true);
});

test('a second entry starts behind a new gate', async () => {
  const first = room().gate;
  room().openRoom();
  room().enter();
  assert.equal(room().open, false);
  assert.notEqual(room().gate, first);
  assert.equal(await settled(room().gate), false);
});

test('expanding and tidying put moved panels back', () => {
  room().drop('chat', { position: [1, 1, 1], yawDeg: 10 });
  assert.ok(room().moved.chat);
  const before = room().arrangement;
  room().setExpanded(true);
  assert.deepEqual(room().moved, {});
  assert.equal(room().arrangement, before + 1);
  room().settle('board', { width: 1.8, height: 1.3 }, { board: { position: [0, 1, -2], yawDeg: 0 } });
  assert.deepEqual([room().moved.board?.position[1], room().sized.board?.width], [1, 1.8]);
  room().tidy();
  assert.deepEqual([room().moved, room().sized], [{}, {}]);
  room().carry({ bearingDeg: 70, distanceM: 2 });
  room().setExpanded(false);
  assert.equal(room().her, null);
  room().setExpanded(true);
  assert.equal(room().expanded, true);
});
