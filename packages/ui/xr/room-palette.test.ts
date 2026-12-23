// Text on every face of the room at 4.5:1 or better.
// SOT: packages/ui/xr/room-palette.ts
// SOT-KEYWORDS: xr room palette contrast wcag test

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '@acme/theme';
import { PAPER_SHADE, ROOM_INK as K, ROOM_PALETTE as P } from './room-palette.ts';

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

const reads = (text: string, faces: Record<string, string>, floor = 4.5) => {
  for (const [name, face] of Object.entries(faces)) assert.ok(ratio(text, face) >= floor, `${name} ${ratio(text, face).toFixed(2)}`);
};

test('light text reads on every dark face', () => {
  const { card, panel, control, controlLit, danger, dangerLit, warning, warningLit } = P;
  reads(P.text, { card, panel, control, controlLit, danger, dangerLit, warning, warningLit });
  reads(P.secondaryText, { card, panel, control });
  reads(P.disabledText, { control });
});

test('print reads on light and yellow keys', () => {
  reads(K.print, { primary: P.primary, primaryLit: P.primaryLit, live: K.live, liveLit: K.liveLit });
});

test('the sentence being said reads, and stands apart', () => reads(K.live, { card: P.card }, 7));

test('nothing in the room is pure black or white, and the paper is under #DADADA', () => {
  for (const colour of [...Object.values(P), ...Object.values(K)]) assert.ok(!['#FFFFFF', '#000000'].includes(colour.toUpperCase()));
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const seen = `#${[0, 1, 2].map((i) => Math.round(at(palette.white, i) * (1 - PAPER_SHADE.opacity) + at(PAPER_SHADE.color, i) * PAPER_SHADE.opacity).toString(16)).join('')}`;
  assert.ok(lum(seen) <= lum('#DADADA'), seen);
});
