#!/usr/bin/env node
// Touch-target gate: every interactive size variant must declare a min-height
// from an age-band target token, and every target token must clear the WCAG 2.2
// AA floor. Doc 08 §4.1 asks for "a CI assertion that every size × dial meets
// its target token"; doc 08 §2.4 supplies the bands.
//
// Static, not rendered: the failure this prevents is someone adding a size (or
// tightening the type ramp) so a control's height quietly stops clearing 44 —
// which a screenshot review would not catch and a child's thumb would.
// SOT: docs/pack/08-visual-hierarchy-spacing-spec.md §2.4, §4.1
// SOT-KEYWORDS: target size touch a11y wcag check gate age-band button
// ponytail: reads the source for the class name rather than booting a renderer —
// the question is "did the variant declare a target", which is textual.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { targets } from '../packages/theme/tokens.ts';

const ROOT = join(import.meta.dirname, '..');
const REM = 16;
const px = (value) => (value.endsWith('rem') ? parseFloat(value) * REM : parseFloat(value));

/** WCAG 2.2 AA (2.5.8) minimum, and the NN/g-derived bands above it. */
const WCAG_AA_FLOOR = 24;

/**
 * Components whose size variants must each declare a target min-height.
 * `interactive` names the tv() variant group that produces tappable sizes.
 */
const COMPONENTS = [{ file: 'packages/app/components/tron-styles.ts', variant: 'size' }];

/*
  The controls are NYC-Tron's (docs/ui/nyc-tron.md). Tron enforces a 44pt floor
  itself and takes the band target through `targetSize` — an inline min
  width/height, which beats any class. Moyo's band numbers live in
  tron-styles.ts as `TARGET`; they must be the token values, or the look
  helpers ask Tron for a size the token scale never promised.
*/
const STYLES = 'packages/app/components/tron-styles.ts';

/**
 * Platform minima for a PRIMARY control, to catch a band being set to a number
 * that clears WCAG's absolute floor but sits under what the platforms ask for.
 * The adult band is the one that matters here — it is the ops/Cool default and
 * the value every non-learner surface inherits.
 * Apple HIG: 44pt. Material 3: 48dp.
 */
const APPLE_MIN = 44;

let failures = 0;

/*
  0. Bands must be declared in PX.

  This is not pedantry about notation — it is the check for a bug that shipped.
  `targets` used to be rem, and apps/mobile/metro.config.js sets Uniwind's
  `polyfills.rem = 14` (kept from the NativeWind migration). So every band was
  multiplied by 14 on device while THIS GATE multiplied by 16, and CI asserted
  44/48/56/72 while the phone rendered 38.5/42/49/63 — the adult band under
  Apple's minimum, the K–2 band 9px under its "2cm" rationale. A target is an
  absolute physical requirement; expressing it relative to a root font size lets
  a bundler setting move it, and nothing downstream can notice.
*/
for (const [band, value] of Object.entries(targets)) {
  if (!value.endsWith('px')) {
    console.error(
      `target-${band} is "${value}" — targets must be declared in px. A rem target is ` +
        'rescaled by the mobile bundler\'s rem polyfill (currently 14), so the device ' +
        'ships a different size than this gate verifies.',
    );
    failures++;
  }
}

// 1. Every declared band clears the WCAG floor, and `adult` clears Apple's.
for (const [band, value] of Object.entries(targets)) {
  const size = px(value);
  if (size < WCAG_AA_FLOOR) {
    console.error(`target-${band} is ${size}px — below the WCAG 2.2 AA floor of ${WCAG_AA_FLOOR}px`);
    failures++;
  }
  if (band !== 'floor' && size < APPLE_MIN) {
    console.error(
      `target-${band} is ${size}px — below Apple's 44pt minimum for a control. ` +
        '`floor` is the only band allowed under it, and it is a CI floor, not a design target.',
    );
    failures++;
  }
}

// 2. Every size variant declares one of them.
const TARGET_CLASS = /min-h-target-([a-z]+)/;

for (const { file, variant } of COMPONENTS) {
  const source = readFileSync(join(ROOT, file), 'utf8');
  // Slice the variant group: `size: { ... },` up to the line that closes it.
  const start = source.indexOf(`${variant}: {`);
  if (start === -1) {
    console.error(`${file}: no \`${variant}\` variant group found — did the component change shape?`);
    failures++;
    continue;
  }
  let depth = 0;
  let end = start;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const block = source.slice(start, end);

  // Each `name: { root: '…' }` entry inside the group is one size.
  for (const [, name, classes] of block.matchAll(/(\w+):\s*\{\s*root:\s*'([^']*)'/g)) {
    const hit = classes.match(TARGET_CLASS);
    if (!hit) {
      console.error(
        `${file}: size "${name}" declares no min-h-target-* class. Padding is not a target — ` +
          'a tightened type ramp shrinks it silently.',
      );
      failures++;
      continue;
    }
    const band = hit[1];
    if (!(band in targets)) {
      console.error(`${file}: size "${name}" references unknown band "target-${band}".`);
      failures++;
      continue;
    }
    const size = px(targets[band]);
    if (size < WCAG_AA_FLOOR) {
      console.error(`${file}: size "${name}" uses target-${band} (${size}px), below the AA floor.`);
      failures++;
    }
  }
}

// 3. tron-styles' TARGET numbers ARE the token bands.
{
  const source = readFileSync(join(ROOT, STYLES), 'utf8');
  const decl = source.match(/export const TARGET = \{([^}]*)\}/);
  if (!decl) {
    console.error(`${STYLES}: no \`TARGET\` band table found.`);
    failures++;
  } else {
    for (const [, band, value] of decl[1].matchAll(/(\w+):\s*(\d+)/g)) {
      if (!(band in targets)) {
        console.error(`${STYLES}: TARGET.${band} names no target token.`);
        failures++;
      } else if (px(targets[band]) !== Number(value)) {
        console.error(`${STYLES}: TARGET.${band} is ${value}, token target-${band} is ${targets[band]}.`);
        failures++;
      }
    }
  }
}

/*
  4. Every Tron press control in shared code carries a band target: it spreads
  a Moyo look helper (buttonLook/iconButtonLook set `targetSize`) or passes
  `targetSize` itself. A bare <Button> would still clear Tron's 44 floor, but it
  would also drop the band a K–2 screen asked for — and Moyo's look with it.
*/
const PRESS_TAGS = /<(Button|IconButton|form\.SubmitButton)\b((?:[^<>]|=>)*?)\/?>/gs;
const files = execSync(
  "grep -rlE \"@nyc-tron/ui/components/(IconButton|Button)'|@nyc-tron/ui/components/forms/app-form'\" packages/app apps --include=*.tsx --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=dist",
  { cwd: ROOT, encoding: 'utf8' },
).trim().split('\n').filter(Boolean);
let pressSites = 0;
for (const file of files) {
  const source = readFileSync(join(ROOT, file), 'utf8');
  for (const match of source.matchAll(PRESS_TAGS)) {
    const [, tag, attrs] = match;
    if (tag === 'Button' && !/@nyc-tron\/ui\/components\/Button'/.test(source)) continue;
    if (tag === 'IconButton' && !/@nyc-tron\/ui\/components\/IconButton'/.test(source)) continue;
    pressSites++;
    if (!/\b(buttonLook|iconButtonLook)\(|\btargetSize=/.test(attrs)) {
      const line = source.slice(0, match.index).split('\n').length;
      console.error(
        `${file}:${line}: <${tag}> has no band target — spread buttonLook()/iconButtonLook() or pass targetSize.`,
      );
      failures++;
    }
  }
}

if (failures) {
  console.error(`\n${failures} touch-target failure(s).`);
  process.exit(1);
}
console.log(
  `targets OK — ${Object.keys(targets).length} bands clear ${WCAG_AA_FLOOR}px; ` +
    `every size variant in ${COMPONENTS.length} recipe(s) declares one; ${pressSites} Tron press controls carry a band target`,
);
