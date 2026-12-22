// The room's promises, measured: nothing overlaps, everything faces the child,
// and every key clears the 4° floor for the youngest band.
// SOT: packages/ui/xr/room-layout.ts
// SOT-KEYWORDS: xr room layout test overlap facing hit size expand

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { minHitSize, type SpatialBand } from './spatial-tokens.ts';
import {
  boardFace, DOCK, halfAngle, keyRow, NATALIE_WIDTH_M, PANEL_GRIP_M, PANEL_HEADER_M, ROOM, roomPose, yawToward,
  type RoomPanelId,
} from './room-layout.ts';

const IDS: RoomPanelId[] = ['lesson', 'board', 'chat'];
const BANDS: SpatialBand[] = ['young', 'child', 'teen', 'adult'];
const deg = (radians: number) => (radians * 180) / Math.PI;

for (const [name, room] of Object.entries(ROOM)) {
  test(`${name}: panels and Natalie never cover one another`, () => {
    const spans = [
      ...IDS.map((id) => ({ id, at: room[id].bearingDeg, half: halfAngle(room[id].width, room[id].distanceM) })),
      { id: 'natalie', at: room.natalie.bearingDeg, half: halfAngle(NATALIE_WIDTH_M, room.natalie.distanceM) },
    ].sort((a, b) => a.at - b.at);
    for (let i = 1; i < spans.length; i++) {
      const gap = (spans[i]!.at - spans[i]!.half) - (spans[i - 1]!.at + spans[i - 1]!.half);
      assert.ok(gap >= 0, `${spans[i - 1]!.id} and ${spans[i]!.id} overlap by ${(-gap).toFixed(2)}°`);
    }
    assert.ok(spans[0]!.at - spans[0]!.half > -62 && spans.at(-1)!.at + spans.at(-1)!.half < 62);
  });

  test(`${name}: Natalie stands clear behind every panel edge`, () => {
    for (const id of IDS) {
      const { width, distanceM } = room[id];
      assert.ok(room.natalie.distanceM - Math.hypot(width / 2, distanceM) >= 0.3, id);
    }
  });

  test(`${name}: the dock clears the panel grips, and heights stay comfortable`, () => {
    const pitch = (DOCK.pitchDeg * Math.PI) / 180;
    const half = 0.1;
    const dockTop = deg(Math.atan((DOCK.riseM + half * Math.cos(pitch)) / DOCK.distanceM));
    for (const id of IDS) {
      const s = room[id];
      const bottom = deg(Math.atan((s.riseM - s.height / 2 - PANEL_GRIP_M) / s.distanceM));
      const top = deg(Math.atan((s.riseM + s.height / 2 + PANEL_HEADER_M(s.height)) / s.distanceM));
      if (id === 'board') assert.ok(bottom > dockTop, `${id} grip at ${bottom.toFixed(1)}°, dock top ${dockTop.toFixed(1)}°`);
      assert.ok(top < 25 && bottom > -25, `${id} spans ${bottom.toFixed(1)}..${top.toFixed(1)}°`);
    }
  });

  test(`${name}: every band gets reachable board keys, with Undo beside Clear`, () => {
    for (const band of BANDS) {
      const { width, height, distanceM } = room.board;
      const face = boardFace(width, height, distanceM, band);
      const floor = minHitSize(distanceM, false, band);
      assert.ok(face.keys.row.keyWidth >= floor - 1e-9 && face.keys.height >= floor - 1e-9, band);
      assert.equal(face.keys.ids.length, face.keys.row.count);
      for (const need of ['draw', 'eraser', 'undo', 'clear'] as const) assert.ok(face.keys.ids.includes(need), `${band} lost ${need}`);
      assert.ok(Math.abs(face.paper.width / face.paper.height - 1.6) < 1e-9);
      assert.ok(face.paper.y - face.paper.height / 2 >= face.keys.y + face.keys.height / 2);
      assert.ok(face.paper.y + face.paper.height / 2 <= height / 2 && face.paper.width <= width);
    }
  });
}

test('the paper grows when the board is expanded', () => {
  for (const band of BANDS) {
    const at = (s: { width: number; height: number; distanceM: number }) => {
      const { paper } = boardFace(s.width, s.height, s.distanceM, band);
      return halfAngle(paper.width, s.distanceM);
    };
    assert.ok(at(ROOM.expanded.board) > at(ROOM.calm.board) * 1.15, band);
  }
});

test('the paper keeps its aspect at any size a child drags the board to', () => {
  for (const [w, h] of [[0.5, 1.4], [3.2, 0.6], [1, 1]] as const) {
    const { paper } = boardFace(w, h, 2, 'adult');
    assert.ok(Math.abs(paper.width / paper.height - 1.6) < 1e-9);
  }
});

test('a station right of centre is on the right and faces the child', () => {
  const eye = [1, 1.4, 2] as const;
  for (const yaw of [0, 90, -135]) {
    const pose = roomPose(eye, yaw, { bearingDeg: 40, distanceM: 2, riseM: 0.1 });
    assert.ok(Math.abs(pose.position[1] - 1.5) < 1e-9);
    assert.ok(Math.abs(Math.hypot(pose.position[0] - eye[0], pose.position[2] - eye[2]) - 2) < 1e-9);
    const back = yawToward(eye, pose.position, 0);
    assert.ok(Math.abs(Math.sin(((back - pose.yawDeg) * Math.PI) / 180)) < 1e-9);
  }
  const right = roomPose([0, 0, 0], 0, { bearingDeg: 90, distanceM: 1 }).position;
  assert.ok(right[0] > 0.999);
});

test('dropping a panel on the child keeps its turn', () => {
  assert.equal(yawToward([0, 1, 0], [0, 1.2, 0], 33), 33);
});

test('a key row fills its width', () => {
  const row = keyRow(1.32, 0.23, 7);
  assert.equal(row.count, 5);
  assert.ok(Math.abs(row.x(0) - row.keyWidth / 2 + 0.66) < 1e-9);
  assert.ok(Math.abs(row.x(4) + row.keyWidth / 2 - 0.66) < 1e-9);
});
