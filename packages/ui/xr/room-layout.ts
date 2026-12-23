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
  /** She stands on the floor, so only her place on it is authored. */
  natalie: { bearingDeg: number; distanceM: number };
}

export interface RoomPose {
  position: Vec3;
  yawDeg: number;
}

/** The grab bar below a panel (viro-external). */
export const PANEL_GRIP_M = 0.075;

/**
 * Everything of her that can be covered: 0.45 m across at the elbows
 * (`packages/avatar/tools/bake-xr-stance.mjs`), and a little for the sway of an
 * idle body.
 */
export const NATALIE_WIDTH_M = 0.5;

/** Clear air kept either side of her, as the child sees it. */
export const NATALIE_AIR_DEG = 0.8;

/*
  SHE STANDS LEVEL WITH THE EDGES OF THE PANELS BESIDE HER, not behind them.
  Level edges slide past one another by almost nothing when a child leans, so
  the air either side of her holds from the whole seat and not from one point.
*/
export const ROOM: { calm: RoomArrangement; expanded: RoomArrangement } = {
  calm: {
    lesson: { bearingDeg: -35.5, distanceM: 2, riseM: 0.02, width: 1, height: 0.8 },
    board: { bearingDeg: 0, distanceM: 2, riseM: -0.02, width: 1.4, height: 1.1 },
    chat: { bearingDeg: 44.6, distanceM: 2.05, riseM: 0, width: 0.66, height: 1.05 },
    natalie: { bearingDeg: 27, distanceM: 2.15 },
  },
  /* The board takes the front; the lesson keeps the question and the chat
     keeps the newest line, so neither is ever out of reach. */
  expanded: {
    lesson: { bearingDeg: -38.6, distanceM: 2, riseM: 0.12, width: 0.62, height: 0.42 },
    board: { bearingDeg: -3, distanceM: 2.2, riseM: 0.02, width: 2, height: 1.485 },
    chat: { bearingDeg: 46.6, distanceM: 2.2, riseM: 0.12, width: 0.62, height: 0.56 },
    natalie: { bearingDeg: 28.8, distanceM: 2.4 },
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
): RoomPose {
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

const wrapDeg = (deg: number): number => ((((deg + 180) % 360) + 360) % 360) - 180;

/** Which way something lies from the child, clockwise from the room's front. */
const bearingTo = (eye: Eye, roomYawDeg: number, at: Eye): number =>
  roomYawDeg - (Math.atan2(eye[0] - at[0], eye[2] - at[2]) * 180) / Math.PI;

/** The same distance and height, at another bearing, turned to face the child. */
const swing = (eye: Eye, roomYawDeg: number, { position }: RoomPose, bearingDeg: number): RoomPose =>
  roomPose(eye, roomYawDeg, {
    bearingDeg,
    distanceM: Math.hypot(position[0] - eye[0], position[2] - eye[2]),
    riseM: position[1] - eye[1],
  });

/** A panel this near is on the child's own head, and has no bearing to speak of. */
const NO_BEARING_M = 0.05;

/**
 * NOTHING COVERS NATALIE. Where a panel of this width may stand, given where it
 * was just put: the same place when she is in clear view, and otherwise the
 * nearest bearing beside her. `side` chooses which, when the caller must.
 *
 * It answers in angles because that is what "covers" means: a panel nearer the
 * child hides more of the room, and one behind her is hidden by her instead.
 */
export function clearOfNatalie(
  eye: Eye,
  roomYawDeg: number,
  her: RoomArrangement['natalie'],
  pose: RoomPose,
  width: number,
  side?: -1 | 1,
): RoomPose {
  const distanceM = Math.hypot(pose.position[0] - eye[0], pose.position[2] - eye[2]);
  if (distanceM < NO_BEARING_M) return pose;
  const off = wrapDeg(bearingTo(eye, roomYawDeg, pose.position) - her.bearingDeg);
  const need = halfAngle(width, distanceM) + halfAngle(NATALIE_WIDTH_M, her.distanceM) + NATALIE_AIR_DEG;
  if (Math.abs(off) >= need - 1e-6) return pose;
  return swing(eye, roomYawDeg, pose, her.bearingDeg + (side ?? (off < 0 ? -1 : 1)) * need);
}

/** Clear air between a panel that grew and the neighbour it moved along. */
const PANEL_AIR_DEG = 1.2;

/**
 * Where a neighbour goes when `grown` has been stretched over it: along to the
 * side it was already on, and past Natalie if she is in the way.
 */
export function stepAside(
  eye: Eye,
  roomYawDeg: number,
  her: RoomArrangement['natalie'],
  grown: { pose: RoomPose; width: number },
  neighbour: { pose: RoomPose; width: number },
): RoomPose {
  const reach = ({ pose, width }: { pose: RoomPose; width: number }) =>
    halfAngle(width, Math.hypot(pose.position[0] - eye[0], pose.position[2] - eye[2]));
  const from = bearingTo(eye, roomYawDeg, grown.pose.position);
  const off = wrapDeg(bearingTo(eye, roomYawDeg, neighbour.pose.position) - from);
  const need = reach(grown) + reach(neighbour) + PANEL_AIR_DEG;
  if (Math.abs(off) >= need - 1e-6) return neighbour.pose;
  const side = off < 0 ? -1 : 1;
  return clearOfNatalie(eye, roomYawDeg, her, swing(eye, roomYawDeg, neighbour.pose, from + side * need), neighbour.width, side);
}

export type BoardKey = 'draw' | 'highlight' | 'eraser' | 'ink' | 'undo' | 'redo' | 'clear' | 'size';

const KEY_ORDER: readonly BoardKey[] = ['draw', 'highlight', 'eraser', 'ink', 'undo', 'redo', 'clear', 'size'];
/* What a small board keeps. Undo always outlives Clear, which it protects. */
const KEY_PRIORITY: readonly BoardKey[] = ['draw', 'eraser', 'undo', 'ink', 'clear', 'size', 'highlight', 'redo'];

/** The tray's own margin, and the space between two keys on it. */
const PAD = 0.025;
const GAP = 0.012;
/** How far the pen, marker and eraser stand up out of the tray. */
export const TOOL_RISE_M = 0.075;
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
  tray: { width: number; height: number; y: number; row: RowLayout; ids: readonly BoardKey[] };
}

/**
 * The board: one sheet of 16:10 paper, and under it one tray with the tools
 * standing in it. The paper keeps its aspect at any size, because the engine's
 * page is 16:10 and stretched paper is ink that lands beside the ray.
 */
export function boardFace(width: number, height: number, distanceM: number, band: SpatialBand): BoardFace {
  const key = minHitSize(distanceM, false, band);
  const paperH = Math.max(0.1, Math.min(width / BOARD_ASPECT, height - key - TOOL_RISE_M));
  const row = keyRow(width - PAD * 2, key, KEY_ORDER.length);
  const kept = new Set(KEY_PRIORITY.slice(0, row.count));
  return {
    paper: { width: paperH * BOARD_ASPECT, height: paperH, y: -height / 2 + key + TOOL_RISE_M + paperH / 2 },
    tray: { width, height: key, y: -height / 2 + key / 2, row, ids: KEY_ORDER.filter((id) => kept.has(id)) },
  };
}

/** The half-angle a flat, facing panel covers, in degrees. */
export const halfAngle = (width: number, distanceM: number): number =>
  (Math.atan(width / 2 / distanceM) * 180) / Math.PI;
