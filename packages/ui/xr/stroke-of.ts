// Quickdraw's stroke records, read defensively.
//
// `ShapeRecord.props` is typed `Record<string, any>` in `@quickdrawjs/core`, so
// the geometry's layout is NOT part of the package's contract. What the
// installed engine writes for a freehand stroke is
// `props: { pts: [[dx, dy, pressure], …], color, size, dash }` with `x`/`y` on
// the record as the stroke's origin — discovered by reading
// `node_modules/@quickdrawjs/react-native/src/board-html.generated.js`, not
// documented anywhere.
//
// That is a coupling a vendor bump can break silently, which is why it lives in
// a file with no renderer in it: it can be asserted. Every field is checked
// before use and a record that does not match is skipped rather than guessed
// at, so the failure mode is a missing stroke a reviewer can see instead of a
// crash in a child's session.
//
// A STROKE'S WEIGHT IS FOUR ENGINE CONSTANTS, and the fork exports all four, so
// they are read rather than mirrored and cannot drift from the 2D board.
//
// The engine draws a stroke one of three ways, and so does this: pressure ink
// from `INK_SIZES` (`inkWidth` below), a highlighter band at
// `SIZES[size] × HIGHLIGHT_SCALE` and `HIGHLIGHT_ALPHA`, and a solid, dashed or
// dotted line at `SIZES[size]`.
// SOT: node_modules/@quickdrawjs/core/src/palette.js · node_modules/@quickdrawjs/core/src/shapes.js
// SOT-KEYWORDS: quickdraw stroke record parse defensive pts freehand highlight geometry vendor internal ink sizes alpha

import { HIGHLIGHT_ALPHA, HIGHLIGHT_SCALE, INK_SIZES, SIZES, inkOptions } from '@quickdrawjs/core';

/**
 * The dash ids the engine treats as pressure ink rather than an even width.
 *
 * `shapes.js:333` branches on `p.dash && p.dash !== 'draw'`: anything else —
 * `'draw'`, or a record with no `dash` at all — takes `drawPath`, which is the
 * `INK_SIZES` outline. `'solid'`, `'dashed'` and `'dotted'` take the even
 * `SIZES` centreline. Both are reachable from the 2D tray, so both are read.
 */
const isPressureInk = (dash: unknown): boolean => dash === undefined || dash === 'draw';

/**
 * How wide the engine's ink is, on average, at the pressure it was drawn with.
 *
 * `INK_SIZES` is a setting, not a width: a pen at half pressure draws 1.7 times
 * it. Drawn at the setting itself, a live stroke is thin in the headset and
 * thickens as soon as the picture of the board replaces it.
 */
function inkWidth(size: number, pts: readonly unknown[], isPen: boolean): number {
  let total = 0;
  let count = 0;
  for (let i = 2; isPen && i < pts.length; i += POINT_STRIDE) {
    const pressure = pts[i];
    if (typeof pressure !== 'number') continue;
    total += pressure;
    count += 1;
  }
  const { size: radius = size, thinning = 0.5, easing = (t: number) => t } = inkOptions(size, { isPen });
  return 2 * radius * easing(0.5 - thinning * (0.5 - (count > 0 ? total / count : 0.5)));
}

/** What this renderer needs from a record, and nothing more. */
export interface StrokeGeometry {
  id: string;
  /** Page-space points, absolute. */
  points: readonly { x: number; y: number }[];
  /** The vendor's colour id, which names the registered ink material. */
  colourId: string;
  /** Page-space stroke width, as the engine's own 2D path would draw it. */
  width: number;
  /**
   * What the engine draws this stroke at — `HIGHLIGHT_ALPHA` for a band, 1 for
   * ink. Resolved here rather than at the renderer so the vendor's numbers all
   * live in one asserted file.
   */
  opacity: number;
  highlight: boolean;
}

/** Three numbers per point: dx, dy, pressure. See `POINT_STRIDE`. */
const POINT_STRIDE = 3;

/**
 * A document record as stroke geometry, or `null` when it is not a stroke.
 *
 * Text, notes, arrows and images are deliberately `null`: the board's tray
 * offers pen, highlighter and eraser only, so anything else in the document
 * came from the web app's fuller tray and has no spatial representation yet.
 * Dropping it silently is wrong, which is why the caller counts what it skipped.
 */
export function strokeOf(id: string, record: unknown): StrokeGeometry | null {
  if (typeof record !== 'object' || record === null) return null;
  const shape = record as { typeName?: unknown; type?: unknown; x?: unknown; y?: unknown; props?: unknown };
  if (shape.typeName !== 'shape') return null;
  if (shape.type !== 'draw' && shape.type !== 'highlight') return null;
  if (typeof shape.x !== 'number' || typeof shape.y !== 'number') return null;
  if (typeof shape.props !== 'object' || shape.props === null) return null;

  const props = shape.props as {
    pts?: unknown;
    color?: unknown;
    size?: unknown;
    dash?: unknown;
    isPen?: unknown;
  };
  if (!Array.isArray(props.pts) || props.pts.length === 0) return null;

  /*
    `pts` IS FLAT, NOT A LIST OF TRIPLES, and reading it as triples is why the
    spatial board rendered nothing at all.

    The engine seeds `pts: [0, 0, pressure]` and extends it with
    `.push(h.x - o.x, h.y - o.y, pressure)` — one array of numbers, three per
    point — and every reader inside it strides by three
    (`for (let l = 0; l < o.pts.length; l += 3)`). A previous version here
    iterated the array and asked `Array.isArray(point)` of each element, which
    is false for a number, so every point was skipped, `points` came out empty,
    and `strokeOf` returned `null` for every stroke on the board. Nothing threw
    and nothing logged: the headset simply showed blank paper.

    The tests missed it because their fixture was built from the same wrong
    assumption. `stroke-of.test.ts` now asserts the flat shape against the
    vendor's own source rather than against what this file expected to find.
  */
  const flat = props.pts;
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < flat.length; i += POINT_STRIDE) {
    const dx = flat[i];
    const dy = flat[i + 1];
    if (typeof dx !== 'number' || typeof dy !== 'number') continue;
    points.push({ x: shape.x + dx, y: shape.y + dy });
  }
  if (points.length === 0) return null;

  const colourId = typeof props.color === 'string' ? props.color : 'black';
  const sizeId = typeof props.size === 'string' ? props.size : 'm';
  const key = (sizeId in SIZES ? sizeId : 'm') as keyof typeof SIZES;
  const highlight = shape.type === 'highlight';

  /*
    THREE WIDTHS, BECAUSE THE ENGINE HAS THREE. A highlighter is a wide band, a
    pressure-ink stroke is the `INK_SIZES` outline, and a styled
    line is the flat `SIZES` centreline. Collapsing them onto `SIZES` is what
    made the headset's ink thin and its highlighter a pencil line.
  */
  const width = highlight
    ? SIZES[key] * HIGHLIGHT_SCALE
    : isPressureInk(props.dash)
      ? inkWidth(INK_SIZES[key], flat, props.isPen === true)
      : SIZES[key];

  return {
    id,
    points,
    colourId,
    width,
    opacity: highlight ? HIGHLIGHT_ALPHA : 1,
    highlight,
  };
}

