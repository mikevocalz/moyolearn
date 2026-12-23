// Map a visionOS spatial pen tip into the XR board's existing pointer stream.
// The board owns stroke state, so controller and pen input cannot steal each other's line.
// SOT: XrBoardSurface.native.tsx · board-pointer.ts · surface-drag.ts
// SOT-KEYWORDS: muse spatial stylus visionos board ink pointer projection pressure

import { BoardPointer } from './board-pointer.ts';
import { xrSurfaceLocal, type XrDragPlane } from './surface-drag.ts';
import type { XrSurfaceInput, XrVector3 } from './XrPanel.types.ts';

export const SPATIAL_STYLUS_SOURCE = -1000;
const CONTACT_METRES = 0.03;

export interface SpatialStylusFrame {
  active?: boolean;
  tracked: boolean;
  position: XrVector3 | null;
  headPosition: XrVector3 | null;
  /** MX Ink aim pose; Muse providers may omit it. */
  aimPosition?: XrVector3 | null;
  aimOrientation?: readonly [number, number, number, number] | null;
  tipPressed: boolean;
  primaryPressed: boolean;
  secondaryPressed: boolean;
  tipPressure?: number | null;
  /** MX Ink pressure-sensitive middle button, used for ray drawing. */
  buttonPressure?: number | null;
  pressure: number;
  deviceId?: string;
  handedness?: 'left' | 'right' | 'unknown';
  poseTimestampMs?: number;
}

export interface SpatialBoardGeometry {
  position: XrVector3;
  yawDeg: number;
  width: number;
  height: number;
  plane: XrDragPlane;
}

type BoardHit = Pick<XrSurfaceInput, 'u' | 'v' | 'pressure'>;
const dot = (a: XrVector3, b: XrVector3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const diff = (a: XrVector3, b: XrVector3): [number, number, number] =>
  [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const finite = (point: XrVector3) => point.length === 3 && point.every(Number.isFinite);

function onPaper(tip: XrVector3, board: SpatialBoardGeometry): boolean {
  return Math.abs(dot(diff(tip, board.plane.planePoint), board.plane.planeNormal)) <= CONTACT_METRES;
}

function aimForward(q: readonly [number, number, number, number]): XrVector3 | null {
  const length = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(length) || length < 1e-6) return null;
  const x = q[0] / length;
  const y = q[1] / length;
  const z = q[2] / length;
  const w = q[3] / length;
  // OpenXR aim poses point along local -Z.
  return [-2 * (x * z + y * w), -2 * (y * z - x * w), -1 + 2 * (x * x + y * y)];
}

/**
 * The tip touches a reachable panel directly. For air drawing, Muse uses the
 * head-through-tip ray; MX Ink uses its native aim pose. Only a forward
 * intersection with the actual board plane can produce ink.
 */
export function spatialStylusHit(
  frame: SpatialStylusFrame,
  board: SpatialBoardGeometry,
): BoardHit | null {
  const tip = frame.position;
  if (frame.active === false || !frame.tracked || !tip || !finite(tip)) return null;
  const { planePoint, planeNormal } = board.plane;
  let point: XrVector3;
  const distance = dot(diff(tip, planePoint), planeNormal);
  if (Math.abs(distance) <= CONTACT_METRES) {
    point = [
      tip[0] - distance * planeNormal[0],
      tip[1] - distance * planeNormal[1],
      tip[2] - distance * planeNormal[2],
    ];
  } else {
    const buttonDown =
      frame.primaryPressed || frame.secondaryPressed || (frame.buttonPressure ?? 0) > 0.01;
    if (!buttonDown) return null;

    let origin: XrVector3;
    let ray: XrVector3;
    if (frame.aimPosition && finite(frame.aimPosition) && frame.aimOrientation) {
      const forward = aimForward(frame.aimOrientation);
      if (!forward) return null;
      origin = frame.aimPosition;
      ray = forward;
    } else {
      const head = frame.headPosition;
      if (!head || !finite(head)) return null;
      origin = head;
      ray = diff(tip, head);
    }

    const denominator = dot(ray, planeNormal);
    if (Math.abs(denominator) < 1e-6) return null;
    const t = dot(diff(planePoint, origin), planeNormal) / denominator;
    if (!Number.isFinite(t) || t <= 0) return null;
    point = [origin[0] + ray[0] * t, origin[1] + ray[1] * t, origin[2] + ray[2] * t];
  }
  const local = xrSurfaceLocal(point, board.position, board.yawDeg, 1);
  const u = local.x / board.width + 0.5;
  const v = 0.5 - local.y / board.height;
  if (![u, v].every(Number.isFinite) || u < 0 || u > 1 || v < 0 || v > 1) return null;
  const rawPressure = Math.abs(distance) <= CONTACT_METRES
    ? (frame.tipPressure ?? frame.pressure)
    : (frame.buttonPressure ?? frame.pressure);
  const pressure = Number.isFinite(rawPressure)
    ? Math.min(1, Math.max(0.05, rawPressure))
    : 1;
  return { u, v, pressure };
}

/** A held side button stays one stroke until release, exit, or tracking loss. */
export class SpatialStylusBoardInput {
  private held = false;
  private blocked = false;
  private lastPressure = 1;

  private readonly pointer: BoardPointer;

  constructor(pointer: BoardPointer) { this.pointer = pointer; }

  handle(frame: SpatialStylusFrame, board: SpatialBoardGeometry): XrSurfaceInput | null {
    if (!frame?.active && frame?.active === false) return this.reset();
    if (!frame?.tracked || !frame.position || !finite(frame.position)) return this.reset();

    const touching = onPaper(frame.position, board);
    const tipDown = frame.tipPressed || (frame.tipPressure ?? 0) > 0.01;
    const buttonDown =
      frame.primaryPressed || frame.secondaryPressed || (frame.buttonPressure ?? 0) > 0.01;
    const pressed = buttonDown || (tipDown && touching);
    if (!pressed) {
      this.held = false;
      this.blocked = false;
      return this.pointer.finish(SPATIAL_STYLUS_SOURCE);
    }

    const hit = spatialStylusHit(frame, board);
    if (!this.held) {
      this.held = true;
      if (!hit || this.pointer.active) {
        this.blocked = true;
        return null;
      }
      const began = this.pointer.begin({ u: hit.u, v: hit.v, source: SPATIAL_STYLUS_SOURCE });
      if (!began) {
        this.blocked = true;
        return null;
      }
      this.lastPressure = hit.pressure ?? 1;
      return { ...began, pressure: this.lastPressure };
    }

    if (this.blocked || !this.pointer.owns(SPATIAL_STYLUS_SOURCE)) return null;
    if (!hit) {
      this.blocked = true;
      return this.pointer.finish(SPATIAL_STYLUS_SOURCE);
    }
    const moved = this.pointer.move({ u: hit.u, v: hit.v, source: SPATIAL_STYLUS_SOURCE });
    if (moved?.phase === 'end') this.blocked = true;
    this.lastPressure = hit.pressure ?? this.lastPressure;
    return moved ? { ...moved, pressure: this.lastPressure } : null;
  }

  reset(): XrSurfaceInput | null {
    this.held = false;
    this.blocked = false;
    return this.pointer.finish(SPATIAL_STYLUS_SOURCE, true);
  }
}
