// Text on every face of the room at 4.5:1 or better.
// SOT: packages/ui/xr/room-palette.ts
// SOT-KEYWORDS: xr room palette contrast wcag test

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROOM_INK as K, ROOM_PALETTE as P } from './room-palette.ts';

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

test('light text reads on every graphite face', () => {
  const { card, panel, control, controlLit, danger, dangerLit, warning, warningLit } = P;
  reads(P.text, { card, panel, control, controlLit, danger, dangerLit, warning, warningLit, print: K.print, printLit: K.printLit });
  reads(P.secondaryText, { card, panel, control });
});

test('print reads on paper, on the paper keys and under the highlighter', () => {
  const { sheet, soft, softLit, live, liveLit } = K;
  reads(K.print, { primary: P.primary, primaryLit: P.primaryLit, sheet, soft, softLit, live, liveLit });
  reads(K.printQuiet, { sheet });
});

test('a key that cannot be pressed can still be read', () => {
  reads(P.disabledText, { card: P.card }, 4.5);
  reads(K.printQuiet, { sheet: K.sheet }, 4.5);
});

test('the highlighter is unmistakable on graphite', () => reads(K.live, { card: P.card, panel: P.panel }, 7));
