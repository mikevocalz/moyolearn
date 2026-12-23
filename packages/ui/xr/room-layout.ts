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

/** She stands on the floor, so only her place on it is ever recorded. */
export interface NataliePlace {
  bearingDeg: number;
  distanceM: number;
}

export interface RoomArrangement extends Record<RoomPanelId, RoomStation> {
  natalie: NataliePlace;
}

export interface RoomPose {
  position: Vec3;
  yawDeg: number;
}

/** The grab bar below a panel (viro-external). */
export const PANEL_GRIP_M = 0.075;

/**
 * THE ONE SHELL. Every panel in the room is this: the same corner, the same
 * margin, a title line, a body and a row of keys. A key or a sheet inside it is
 * rounded by what the margin leaves of the corner, so every curve in the room
 * shares a centre with the one around it.
 *
 * Apple states the corner rule for visionOS (inner radius + padding = outer):
 * https://developer.apple.com/videos/play/wwdc2023/10076/
 */
export const PANEL = {
  pad: 0.03,
  radius: 0.06,
  innerRadius: 0.03,
  title: 0.074,
  gap: 0.024,
  /** Words stand in from the margin by this, so they clear the corner. */
  textInset: 0.02,
  /** And start this far under the title. */
  textTop: 0.026,
} as const;

/**
 * Everything of her that can be covered: 0.45 m across at the elbows
 * (`packages/avatar/tools/bake-xr-stance.mjs`), and a little for the sway of an
 * idle body.
 */
export const NATALIE_WIDTH_M = 0.5;

/** Clear air kept either side of her, as the child sees it. */
export const NATALIE_AIR_DEG = 0.8;

/*
  ONE DISTANCE, ONE LINE. The panels of an arrangement stand at the same
  distance and the same height, so their titles and their keys line up across
  the room and a child's eyes refocus only to look at her. Their centres hang a
  few degrees below the eye, as Android XR places a panel:
  https://developer.android.com/design/ui/xr/guides/spatial-ui

  She stands level with the edges of the panels beside her. Level edges slide
  past one another by almost nothing when a child leans, so the air either side
  of her holds from the whole seat and not from one point.
*/
export const ROOM: { calm: RoomArrangement; expanded: RoomArrangement } = {
  calm: {
    lesson: { bearingDeg: -32.8, distanceM: 2.05, riseM: -0.14, width: 1, height: 1.1 },
    board: { bearingDeg: 0, distanceM: 2.05, riseM: -0.14, width: 1.3, height: 1.1 },
    chat: { bearingDeg: 43, distanceM: 2.05, riseM: -0.14, width: 0.7, height: 1.1 },
    natalie: { bearingDeg: 25.4, distanceM: 2.15 },
  },
  /* The board takes the front; the lesson keeps the question and the chat
     keeps the newest line, so neither is ever out of reach. */
  expanded: {
    lesson: { bearingDeg: -36, distanceM: 2.2, riseM: -0.03, width: 0.64, height: 0.66 },
    board: { bearingDeg: -3, distanceM: 2.2, riseM: -0.03, width: 1.9, height: 1.486 },
    chat: { bearingDeg: 43.2, distanceM: 2.2, riseM: -0.03, width: 0.64, height: 0.66 },
    natalie: { bearingDeg: 27.6, distanceM: 2.35 },
  },
};

/** Within arm's comfort, below the eye line, tipped up to face it. */
export const DOCK = { bearingDeg: 0, distanceM: 1.3, riseM: -0.62, width: 0.84, pitchDeg: -24 } as const;

/** Where the preloader hangs: the board's own place, so nothing jumps after. */
export const PRELOADER = { bearingDeg: 0, distanceM: 2.05, riseM: -0.14, width: 1.2, height: 0.75 } as const;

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
  her: NataliePlace,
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
  her: NataliePlace,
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

/** Near enough to talk to and far enough to see whole. */
const HER_REACH_M = { min: 1.2, max: 4 } as const;

/**
 * Where she stands when a child has carried her somewhere: there, if nothing is
 * in front of it, and otherwise the nearest place that is in clear view. It is
 * she who gives way and not the panels, because it is she who was moved.
 */
export function placeNatalie(
  eye: Eye,
  roomYawDeg: number,
  at: Eye,
  panels: readonly { pose: RoomPose; width: number }[],
): NataliePlace {
  const distanceM = Math.min(HER_REACH_M.max, Math.max(HER_REACH_M.min, Math.hypot(at[0] - eye[0], at[2] - eye[2])));
  const wanted = wrapDeg(bearingTo(eye, roomYawDeg, at));
  const taken = panels.map(({ pose, width }) => ({
    at: wrapDeg(bearingTo(eye, roomYawDeg, pose.position)),
    need: halfAngle(width, Math.max(NO_BEARING_M, Math.hypot(pose.position[0] - eye[0], pose.position[2] - eye[2])))
      + halfAngle(NATALIE_WIDTH_M, distanceM) + NATALIE_AIR_DEG,
  }));
  const free = (bearing: number) => taken.every((p) => Math.abs(wrapDeg(bearing - p.at)) >= p.need - 1e-6);
  const best = [wanted, ...taken.flatMap((p) => [p.at - p.need, p.at + p.need])]
    .filter(free)
    .sort((a, b) => Math.abs(wrapDeg(a - wanted)) - Math.abs(wrapDeg(b - wanted)))[0];
  return { bearingDeg: wrapDeg(best ?? wanted), distanceM };
}

export type BoardKey = 'draw' | 'highlight' | 'eraser' | 'ink' | 'undo' | 'redo' | 'clear' | 'size';

const KEY_ORDER: readonly BoardKey[] = ['draw', 'highlight', 'eraser', 'ink', 'undo', 'redo', 'clear', 'size'];
/* What a small board keeps. Undo always outlives Clear, which it protects. */
const KEY_PRIORITY: readonly BoardKey[] = ['draw', 'eraser', 'undo', 'ink', 'clear', 'size', 'highlight', 'redo'];

/** Between two keys. */
const GAP = 0.012;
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

export interface PanelFrame {
  /** The row of keys, and the width everything sits in. */
  inner: number;
  key: number;
  titleY: number;
  keysY: number;
  /** What is left between the title and the keys. */
  body: { top: number; bottom: number; height: number };
}

/** Where a panel's parts go. A panel with no keys gives their room to the body. */
export function panelFrame(width: number, height: number, distanceM: number, band: SpatialBand, keyRows = 1): PanelFrame {
  const { pad, title, gap } = PANEL;
  const key = minHitSize(distanceM, false, band);
  const top = height / 2 - pad - title;
  const bottom = -height / 2 + pad + (keyRows > 0 ? keyRows * key + (keyRows - 1) * GAP + gap : 0);
  return {
    inner: width - pad * 2, key, titleY: height / 2 - pad - title / 2, keysY: -height / 2 + pad + key / 2,
    body: { top, bottom, height: Math.max(0, top - bottom) },
  };
}

export interface BoardFace {
  frame: PanelFrame;
  paper: { width: number; height: number; y: number };
  keys: { row: RowLayout; ids: readonly BoardKey[] };
}

/**
 * The board: the shell, with a sheet of 16:10 paper for a body. The paper keeps
 * its aspect at any size, because the engine's page is 16:10 and stretched
 * paper is ink that lands beside the ray.
 */
export function boardFace(width: number, height: number, distanceM: number, band: SpatialBand): BoardFace {
  const frame = panelFrame(width, height, distanceM, band);
  const paperH = Math.max(0.1, Math.min(frame.inner / BOARD_ASPECT, frame.body.height));
  const row = keyRow(frame.inner, frame.key, KEY_ORDER.length);
  const kept = new Set(KEY_PRIORITY.slice(0, row.count));
  return {
    frame,
    paper: { width: paperH * BOARD_ASPECT, height: paperH, y: (frame.body.top + frame.body.bottom) / 2 },
    keys: { row, ids: KEY_ORDER.filter((id) => kept.has(id)) },
  };
}

/** The half-angle a flat, facing panel covers, in degrees. */
export const halfAngle = (width: number, distanceM: number): number =>
  (Math.atan(width / 2 / distanceM) * 180) / Math.PI;
