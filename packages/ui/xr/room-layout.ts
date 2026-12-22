// Where everything in the spatial tutor room stands, as arithmetic.
//
// One table per arrangement, in the child's own terms: how far round, how far
// out, how far above or below the eye. The scene, the grips and the tests all
// read this file, so "nothing overlaps" is a red test rather than a hope.
// SOT: packages/ui/xr/spatial-tokens.ts · packages/app/features/tutor/xr-room
// SOT-KEYWORDS: xr room layout bearing distance panel expand board lesson chat dock natalie overlap comfort

import { minHitSize, type SpatialBand } from './spatial-tokens.ts';

type Vec3 = [number, number, number];
type Eye = readonly [number, number, number];

export type RoomPanelId = 'lesson' | 'board' | 'chat';

/** A place in the room, measured from the child's eye. Bearing is clockwise. */
export interface RoomStation {
  bearingDeg: number;
  /** Horizontal distance from the eye, in metres. */
  distanceM: number;
  /** Centre height relative to the eye, in metres. */
  riseM: number;
  width: number;
  height: number;
}

export interface RoomArrangement extends Record<RoomPanelId, RoomStation> {
  /**
   * She stands on the floor, so only her place on it is authored. It is behind
   * the panels' near edges: her model holds its arms out, and any closer her
   * hand comes through the board.
   */
  natalie: { bearingDeg: number; distanceM: number };
}

/** The title strip above a panel and the grab bar below it (viro-external). */
export const PANEL_HEADER_M = (height: number): number => Math.max(0.1, height * 0.11) + 0.015;
export const PANEL_GRIP_M = 0.075;

/** Her body, shoulder to shoulder. Her arms may pass behind a panel's edge. */
export const NATALIE_WIDTH_M = 0.46;

export const ROOM: { calm: RoomArrangement; expanded: RoomArrangement } = {
  calm: {
    lesson: { bearingDeg: -37.5, distanceM: 2, riseM: 0.02, width: 1.1, height: 0.8 },
    board: { bearingDeg: 0, distanceM: 2, riseM: -0.02, width: 1.4, height: 1.1 },
    chat: { bearingDeg: 43.5, distanceM: 1.9, riseM: 0, width: 0.66, height: 1.05 },
    natalie: { bearingDeg: 27, distanceM: 2.6 },
  },
  /* The board takes the front; the lesson keeps the question and the chat
     keeps the newest line, so neither is ever out of reach. */
  expanded: {
    lesson: { bearingDeg: -37.5, distanceM: 2, riseM: 0.12, width: 0.62, height: 0.4 },
    board: { bearingDeg: 0, distanceM: 2.2, riseM: 0.02, width: 2, height: 1.485 },
    chat: { bearingDeg: 50, distanceM: 1.9, riseM: 0.12, width: 0.66, height: 0.5 },
    natalie: { bearingDeg: 31, distanceM: 2.9 },
  },
};

/** Within arm's comfort, below the eye line, tipped up to face it. */
export const DOCK = { bearingDeg: 0, distanceM: 1.3, riseM: -0.62, width: 0.96, pitchDeg: -24 } as const;

/** Where the preloader hangs: the board's own place, so nothing jumps after. */
export const PRELOADER = { bearingDeg: 0, distanceM: 2, riseM: 0.02, width: 1.2, height: 0.75 } as const;

/**
 * A station in world space, turned to face the child. A panel with yaw θ has
 * its normal along `[sinθ, 0, cosθ]`, so it stands `distanceM` back along it.
 */
export function roomPose(
  eye: Eye,
  roomYawDeg: number,
  station: { bearingDeg: number; distanceM: number; riseM?: number },
): { position: Vec3; yawDeg: number } {
  const yawDeg = roomYawDeg - station.bearingDeg;
  const yaw = (yawDeg * Math.PI) / 180;
  return {
    position: [
      eye[0] - Math.sin(yaw) * station.distanceM,
      eye[1] + (station.riseM ?? 0),
      eye[2] - Math.cos(yaw) * station.distanceM,
    ],
    yawDeg,
  };
}

/** The yaw that turns something dropped at `position` back toward the child. */
export function yawToward(eye: Eye, position: Eye, fallbackDeg: number): number {
  const x = eye[0] - position[0];
  const z = eye[2] - position[2];
  return Math.hypot(x, z) < 1e-3 ? fallbackDeg : (Math.atan2(x, z) * 180) / Math.PI;
}

export type BoardKey = 'draw' | 'highlight' | 'eraser' | 'ink' | 'undo' | 'redo' | 'clear';

const KEY_ORDER: readonly BoardKey[] = ['draw', 'highlight', 'eraser', 'ink', 'undo', 'redo', 'clear'];
/* What a small board keeps. Undo always outlives Clear, which it protects. */
const KEY_PRIORITY: readonly BoardKey[] = ['draw', 'eraser', 'undo', 'ink', 'clear', 'highlight', 'redo'];

const PAD = 0.04;
const GAP = 0.02;
const BOARD_ASPECT = 16 / 10;

export interface RowLayout {
  count: number;
  keyWidth: number;
  /** Centre of key `i`, from the row's own centre. */
  x(i: number): number;
}

/** As many equal keys as fit at or above `minKey`, sharing the whole width. */
export function keyRow(width: number, minKey: number, wanted: number, gap = GAP): RowLayout {
  const count = Math.max(1, Math.min(wanted, Math.floor((width + gap) / (minKey + gap))));
  const keyWidth = (width - gap * (count - 1)) / count;
  return { count, keyWidth, x: (i) => (keyWidth + gap) * i + keyWidth / 2 - width / 2 };
}

export interface BoardFace {
  paper: { width: number; height: number; y: number };
  keys: { width: number; height: number; y: number; row: RowLayout; ids: readonly BoardKey[] };
}

/**
 * The board panel's inside: one sheet of 16:10 paper and one row of tools.
 * The paper keeps its aspect at any size, because the engine's page is 16:10
 * and stretched paper is ink that lands beside the ray.
 */
export function boardFace(width: number, height: number, distanceM: number, band: SpatialBand): BoardFace {
  const key = minHitSize(distanceM, false, band);
  const innerW = width - PAD * 2;
  const paperRoom = height - PAD * 2 - GAP - key;
  const paperH = Math.max(0.1, Math.min(innerW / BOARD_ASPECT, paperRoom));
  const slack = Math.max(0, paperRoom - paperH);
  const row = keyRow(innerW, key, KEY_ORDER.length);
  const kept = new Set(KEY_PRIORITY.slice(0, row.count));
  return {
    paper: { width: paperH * BOARD_ASPECT, height: paperH, y: height / 2 - PAD - slack / 2 - paperH / 2 },
    keys: { width: innerW, height: key, y: -height / 2 + PAD + key / 2, row, ids: KEY_ORDER.filter((id) => kept.has(id)) },
  };
}

/** The half-angle a flat, facing panel covers, in degrees. */
export const halfAngle = (width: number, distanceM: number): number =>
  (Math.atan(width / 2 / distanceM) * 180) / Math.PI;
