// Text on every face of the room at 4.5:1 or better.
// SOT: packages/ui/xr/room-palette.ts
// SOT-KEYWORDS: xr room palette contrast wcag test

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROOM_PALETTE as P } from './room-palette.ts';

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

test('white text reads on every face', () => {
  for (const face of ['card', 'panel', 'control', 'controlLit', 'primary', 'primaryLit', 'danger', 'dangerLit', 'warning'] as const) {
    assert.ok(ratio(P.text, P[face]) >= 4.5, `${face} ${ratio(P.text, P[face]).toFixed(2)}`);
  }
});

test('quiet text reads on cards, panels and resting controls', () => {
  for (const face of ['card', 'panel', 'control'] as const) assert.ok(ratio(P.secondaryText, P[face]) >= 4.5, face);
});
