// The vendor-internal record shape, pinned.
//
// `strokeOf` reads a key (`props.pts`) that `@quickdrawjs/core` types as
// `any` — so a vendor bump can change it with no type error anywhere. These
// assertions are the only thing that would notice. They also pin the skip
// behaviour, because the alternative to skipping an unrecognised record is
// throwing inside a render during a child's session.
// SOT: packages/ui/xr/stroke-of.ts
// SOT-KEYWORDS: stroke record test quickdraw pts defensive parse skip highlight

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HIGHLIGHT_ALPHA, HIGHLIGHT_SCALE, INK_SIZES, SIZES } from '@quickdrawjs/core';
import { strokeOf } from './stroke-of.ts';

const freehand = (over: Record<string, unknown> = {}) => ({
  id: 'shape:a',
  typeName: 'shape',
  type: 'draw',
  x: 100,
  y: 200,
  rot: 0,
  z: 0,
  props: { pts: [0, 0, 0.5, 10, 4, 0.6], color: 'blue', size: 'm', dash: 'solid' },
  ...over,
});

test('a freehand record becomes absolute page points', () => {
  const stroke = strokeOf('shape:a', freehand());
  assert.notEqual(stroke, null);
  // `pts` are deltas from the record's own origin, which is the part that is
  // easy to get wrong and impossible to see in a screenshot.
  assert.deepEqual(stroke?.points, [
    { x: 100, y: 200 },
    { x: 110, y: 204 },
  ]);
  assert.equal(stroke?.colourId, 'blue');
  assert.equal(stroke?.highlight, false);
  assert.ok((stroke?.width ?? 0) > 0, 'the vendor size id did not resolve to a width');
});

test('a highlighter record is the same geometry, marked', () => {
  const stroke = strokeOf('shape:h', freehand({ type: 'highlight' }));
  assert.equal(stroke?.highlight, true);
});

test('records the spatial board cannot draw are skipped, not guessed at', () => {
  const cases: [string, unknown][] = [
    ['a text shape', freehand({ type: 'text' })],
    ['an asset record', { id: 'asset:1', typeName: 'asset', src: 'data:', w: 1, h: 1 }],
    ['no props at all', freehand({ props: undefined })],
    ['props with no pts', freehand({ props: { color: 'black' } })],
    ['an empty pts array', freehand({ props: { pts: [], color: 'black' } })],
    ['a non-numeric origin', freehand({ x: '100' })],
    ['null', null],
    ['a string', 'shape:a'],
  ];
  for (const [what, record] of cases) {
    assert.equal(strokeOf('id', record), null, `${what} was read as a stroke`);
  }
});

test('a malformed point inside a good stroke drops that point, not the stroke', () => {
  const stroke = strokeOf('shape:a', freehand({ props: { pts: [0, 0, 0.5, 'nope', 4, 0.5, 5, 5, 0.5], color: 'red', size: 'm' } }));
  assert.deepEqual(stroke?.points, [
    { x: 100, y: 200 },
    { x: 105, y: 205 },
  ]);
});

test('missing colour and size fall back rather than throwing', () => {
  const stroke = strokeOf('shape:a', freehand({ props: { pts: [0, 0, 0.5] } }));
  assert.equal(stroke?.colourId, 'black');
  assert.ok((stroke?.width ?? 0) > 0);
});

/*
  THE CONSTANTS A STROKE'S WEIGHT IS MADE OF. `stroke-of.ts` reads all four from
  the engine, so this pins what they are: a bump that retunes the pencil fails
  here and is a decision, not a surprise on a child's paper.
*/
test('the pen and highlighter weigh what the engine says they do', () => {
  assert.deepEqual(INK_SIZES, { s: 3.2, m: 4.6, l: 6.2, xl: 10 });
  assert.deepEqual(SIZES, { s: 2.5, m: 4, l: 6.5, xl: 10 });
  assert.equal(HIGHLIGHT_ALPHA, 0.55);
  assert.equal(HIGHLIGHT_SCALE, 4.5);
});

test('a pressure-ink stroke is the INK_SIZES weight, not the SIZES one', () => {
  /*
    `shapes.js:333` sends anything whose dash is absent or `'draw'` down
    `drawPath`, which builds its outline from `INK_SIZES[p.size]`. Resolving it
    through `SIZES` drew a default `m` pen at 4 page px where the 2D board draws
    4.6 — thin, and invisible in a screenshot because a thin line still
    looks like a line.
  */
  assert.equal(strokeOf('shape:a', freehand({ props: { pts: [0, 0, 0.5], size: 'm', dash: 'draw' } }))?.width, INK_SIZES.m);
  assert.equal(strokeOf('shape:a', freehand({ props: { pts: [0, 0, 0.5], size: 's' } }))?.width, INK_SIZES.s);
  assert.equal(strokeOf('shape:a', freehand({ props: { pts: [0, 0, 0.5], size: 'l' } }))?.width, INK_SIZES.l);
});

test('a styled line is the flat SIZES centreline, because the engine draws it that way', () => {
  for (const dash of ['solid', 'dashed', 'dotted'] as const) {
    assert.equal(
      strokeOf('shape:a', freehand({ props: { pts: [0, 0, 0.5], size: 'm', dash } }))?.width,
      SIZES.m,
      `dash=${dash} did not take the even-width path`,
    );
  }
});

test('a highlighter is a band at the vendor alpha, not a pencil line at 0.4', () => {
  const stroke = strokeOf('shape:h', freehand({ type: 'highlight', props: { pts: [0, 0, 0.5], size: 'm' } }));
  // SIZES.m × HIGHLIGHT_SCALE — 18 page px, where this used to draw 4.
  assert.equal(stroke?.width, 18);
  assert.equal(stroke?.opacity, 0.55);
});

test('ink is fully opaque, and an unknown size id is the m default in every path', () => {
  assert.equal(strokeOf('shape:a', freehand())?.opacity, 1);
  assert.equal(strokeOf('shape:a', freehand({ props: { pts: [0, 0, 0.5], size: 'xxl' } }))?.width, INK_SIZES.m);
});
