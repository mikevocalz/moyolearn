// The room's promises, measured: nothing overlaps, everything faces the child,
// and every key clears the 4° floor for the youngest band.
// SOT: packages/ui/xr/room-layout.ts
// SOT-KEYWORDS: xr room layout test overlap facing hit size expand

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { minHitSize, type SpatialBand } from './spatial-tokens.ts';
import {
  boardFace, clearOfNatalie, DOCK, halfAngle, keyRow, NATALIE_AIR_DEG, NATALIE_WIDTH_M, PANEL, PANEL_GRIP_M, panelFrame, placeNatalie, ROOM,
  roomPose, stepAside, yawToward, type RoomPanelId,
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
      const beside = spans[i]!.id === 'natalie' || spans[i - 1]!.id === 'natalie';
      assert.ok(gap >= (beside ? NATALIE_AIR_DEG : 1), `${spans[i - 1]!.id} and ${spans[i]!.id} are ${gap.toFixed(2)}° apart`);
    }
    assert.ok(spans[0]!.at - spans[0]!.half >= -55 && spans.at(-1)!.at + spans.at(-1)!.half <= 55);
  });

  test(`${name}: the dock stops short of her`, () => {
    const her = room.natalie.bearingDeg - halfAngle(NATALIE_WIDTH_M, room.natalie.distanceM);
    assert.ok(DOCK.bearingDeg + halfAngle(DOCK.width, DOCK.distanceM) + NATALIE_AIR_DEG <= her);
  });

  /* Panel edges level with her barely slide across her when a child leans. */
  test(`${name}: she stays uncovered when the child leans`, () => {
    const her = roomPose([0, 0, 0], 0, room.natalie).position;
    for (const lean of [-0.12, -0.06, 0.06, 0.12]) {
      const bearing = (x: number, z: number) => deg(Math.atan2(x - lean, -z));
      const near = bearing(her[0], her[2]);
      const half = halfAngle(NATALIE_WIDTH_M, Math.hypot(her[0] - lean, her[2]));
      for (const id of IDS) {
        const { position, yawDeg } = roomPose([0, 0, 0], 0, room[id]);
        const yaw = (yawDeg * Math.PI) / 180;
        const edges = [-1, 1].map((side) => bearing(
          position[0] + (side * Math.cos(yaw) * room[id].width) / 2,
          position[2] - (side * Math.sin(yaw) * room[id].width) / 2,
        ));
        const gap = Math.max(Math.min(...edges) - (near + half), near - half - Math.max(...edges));
        assert.ok(gap >= 0, `${id} covers her by ${(-gap).toFixed(2)}° at ${lean} m`);
      }
    }
  });

  test(`${name}: the dock clears the panel grips, and heights stay comfortable`, () => {
    const pitch = (DOCK.pitchDeg * Math.PI) / 180;
    const half = 0.1;
    const dockTop = deg(Math.atan((DOCK.riseM + half * Math.cos(pitch)) / DOCK.distanceM));
    for (const id of IDS) {
      const s = room[id];
      const bottom = deg(Math.atan((s.riseM - s.height / 2 - PANEL_GRIP_M) / s.distanceM));
      const top = deg(Math.atan((s.riseM + s.height / 2) / s.distanceM));
      if (id === 'board') assert.ok(bottom > dockTop, `${id} grip at ${bottom.toFixed(1)}°, dock top ${dockTop.toFixed(1)}°`);
      assert.ok(top < 25 && bottom > -25, `${id} spans ${bottom.toFixed(1)}..${top.toFixed(1)}°`);
    }
  });

  test(`${name}: the panels share a distance, a height and a line`, () => {
    for (const key of ['distanceM', 'riseM'] as const) assert.equal(new Set(IDS.map((id) => room[id][key])).size, 1, key);
    const { lesson, chat, board } = room;
    assert.equal(lesson.height, chat.height);
    if (name === 'calm') assert.equal(board.height, lesson.height);
    assert.ok(board.riseM < 0, 'centres hang below the eye');
  });

  test(`${name}: every band gets reachable board keys, with Undo beside Clear`, () => {
    for (const band of BANDS) {
      const { width, height, distanceM } = room.board;
      const { frame, keys, paper } = boardFace(width, height, distanceM, band);
      const floor = minHitSize(distanceM, false, band);
      assert.ok(keys.row.keyWidth >= floor - 1e-9 && frame.key >= floor - 1e-9, band);
      assert.equal(keys.ids.length, keys.row.count);
      for (const need of ['draw', 'eraser', 'undo', 'clear'] as const) assert.ok(keys.ids.includes(need), `${band} lost ${need}`);
      assert.ok(Math.abs(paper.width / paper.height - 1.6) < 1e-9);
      assert.ok(paper.y + paper.height / 2 <= frame.body.top + 1e-9 && paper.y - paper.height / 2 >= frame.body.bottom - 1e-9);
      assert.ok(paper.width <= frame.inner + 1e-9);
    }
    /* At its own size the paper fills the shell: one margin all the way round. */
    const own = boardFace(room.board.width, room.board.height, room.board.distanceM, 'adult');
    assert.ok(own.frame.inner - own.paper.width < 0.012, `${(own.frame.inner - own.paper.width).toFixed(3)} m loose`);
  });
}

test('every corner inside a panel shares a centre with the corner around it', () => {
  assert.equal(PANEL.innerRadius + PANEL.pad, PANEL.radius);
});

test('a panel without keys gives their room to the body', () => {
  const withKeys = panelFrame(1, 1.1, 2, 'adult');
  const without = panelFrame(1, 1.1, 2, 'adult', 0);
  assert.ok(Math.abs(without.body.height - withKeys.body.height - withKeys.key - PANEL.gap) < 1e-9);
});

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

const at = (bearingDeg: number, distanceM = 2, riseM = 0) => roomPose([0.4, 1.4, 1], 30, { bearingDeg, distanceM, riseM });
const bearingOf = (position: readonly [number, number, number]) => 30 - deg(Math.atan2(-(position[0] - 0.4), -(position[2] - 1)));

test('a panel put down over Natalie comes to rest beside her', () => {
  const her = ROOM.calm.natalie;
  for (const width of [0.5, 1, 1.4, 2]) {
    for (const distanceM of [0.9, 1.6, 2, 3]) {
      for (let bearing = -60; bearing <= 90; bearing += 3) {
        const put = at(bearing, distanceM, 0.1);
        const rest = clearOfNatalie([0.4, 1.4, 1], 30, her, put, width);
        const off = Math.abs(bearingOf(rest.position) - her.bearingDeg);
        const clear = halfAngle(width, distanceM) + halfAngle(NATALIE_WIDTH_M, her.distanceM);
        assert.ok(off >= clear, `${width} m at ${bearing}° still covers her`);
        assert.ok(Math.abs(rest.position[1] - put.position[1]) < 1e-9);
        assert.ok(Math.abs(Math.hypot(rest.position[0] - 0.4, rest.position[2] - 1) - distanceM) < 1e-9);
        if (Math.abs(bearing - her.bearingDeg) > clear + NATALIE_AIR_DEG) assert.equal(rest, put);
      }
    }
  }
});

test('it goes to the side it was put down on, and stays put when put there again', () => {
  const her = ROOM.calm.natalie;
  const eye = [0.4, 1.4, 1] as const;
  const right = clearOfNatalie(eye, 30, her, at(her.bearingDeg + 2), 0.66);
  const left = clearOfNatalie(eye, 30, her, at(her.bearingDeg - 2), 0.66);
  assert.ok(bearingOf(right.position) > her.bearingDeg && bearingOf(left.position) < her.bearingDeg);
  assert.equal(clearOfNatalie(eye, 30, her, right, 0.66), right);
});

test('a stretched board moves its neighbours along instead of covering them', () => {
  const eye = [0.4, 1.4, 1] as const;
  const { natalie: her, lesson, board, chat } = ROOM.calm;
  const grown = { pose: clearOfNatalie(eye, 30, her, at(6), 1.9), width: 1.9 };
  const edge = bearingOf(grown.pose.position) - halfAngle(1.9, 2);
  const moved = stepAside(eye, 30, her, grown, { pose: at(lesson.bearingDeg), width: lesson.width });
  assert.ok(bearingOf(moved.position) + halfAngle(lesson.width, 2) < edge);
  /* The chat is already past her, so it has no reason to move. */
  const words = { pose: at(chat.bearingDeg, chat.distanceM), width: chat.width };
  assert.equal(stepAside(eye, 30, her, grown, words), words.pose);
  /* A lesson that grows pushes the board toward her, and the board goes round. */
  const wide = { pose: at(-20), width: 2.2 };
  const past = stepAside(eye, 30, her, wide, { pose: at(board.bearingDeg), width: board.width });
  assert.ok(bearingOf(past.position) - halfAngle(board.width, 2) > her.bearingDeg + halfAngle(NATALIE_WIDTH_M, her.distanceM));
});

test('carried anywhere, she is put down in clear view', () => {
  const eye = [0.4, 1.4, 1] as const;
  for (const room of Object.values(ROOM)) {
    const panels = [...IDS.map((id) => room[id]), DOCK].map((s) => ({ pose: roomPose(eye, 30, s), width: s.width }));
    for (let bearing = -180; bearing < 180; bearing += 5) {
      for (const distanceM of [0.3, 1.5, 2.5, 9]) {
        const her = placeNatalie(eye, 30, roomPose(eye, 30, { bearingDeg: bearing, distanceM }).position, panels);
        assert.ok(her.distanceM >= 1.2 && her.distanceM <= 4);
        /* The panels agree she is clear: not one of them would have to move. */
        for (const { pose, width } of panels) assert.equal(clearOfNatalie(eye, 30, her, pose, width), pose);
      }
    }
  }
});

test('she stays exactly where she is put when nothing is in the way', () => {
  const eye = [0, 1.4, 0] as const;
  const put = roomPose(eye, 0, { bearingDeg: 100, distanceM: 2 }).position;
  const her = placeNatalie(eye, 0, put, [{ pose: roomPose(eye, 0, ROOM.calm.board), width: 1.3 }]);
  assert.ok(Math.abs(her.bearingDeg - 100) < 1e-9 && Math.abs(her.distanceM - 2) < 1e-9);
});
