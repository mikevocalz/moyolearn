// The filled outline QuickDraw draws for a pen stroke, for the Forge renderer.
//
// Forge asks its host for this. `@viro-external/ui` ships one, with pen widths
// copied from an older engine, so a medium pen would be 13% heavier in the
// headset than on the tablet. This one uses the engine's own numbers.
// SOT: node_modules/@quickdrawjs/core/src/shapes.js (drawPath)
// SOT-KEYWORDS: board ink outline forge quickdraw stroke width pressure

import { INK_SIZES, inkOptions, strokeOutline, type ShapeRecord } from '@quickdrawjs/core';

/** Flat `[x, y, ...]` from the shape's origin; `undefined` for anything not filled as ink. */
export function boardInkOutline({ type, props }: ShapeRecord): number[] | undefined {
  if (type !== 'draw' || (props.dash && props.dash !== 'draw')) return undefined;
  const width = INK_SIZES[props.size as keyof typeof INK_SIZES] ?? INK_SIZES.m;
  return strokeOutline(props.pts, inkOptions(width, { isPen: !!props.isPen, done: !!props.done }));
}
