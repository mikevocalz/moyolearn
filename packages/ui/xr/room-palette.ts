// The tutor room's colours: one soft graphite, and one highlighter.
//
// Every panel is the same dark grey, because the child's work should be the
// brightest thing in the room and because a key that lights under a ray shows
// best on a dark ground. Neither end of the scale is used: Meta asks headset
// apps to avoid pure black and white, and to keep a light ground at #DADADA or
// darker (https://developers.meta.com/horizon/documentation/android-apps/design-requirements).
//
// Yellow has one meaning: this is on right now. It marks the tool in the hand,
// the ink in the pen, the sentence Natalie is saying and the open microphone.
// SOT: packages/theme/tokens.ts
// SOT-KEYWORDS: xr room palette viro ui theme graphite highlighter paper glare shade contrast

import { palette, spatialGraphite as graphite } from '@acme/theme';

const { burgundy: highlighter, flame, sun } = palette;

/** Keys are `ViroUIPalette`'s; every pair is asserted in `room-palette.test.ts`. */
export const ROOM_PALETTE = {
  card: graphite[800],
  panel: graphite[800],
  control: graphite[700],
  controlLit: graphite[600],
  primary: graphite[200],
  primaryLit: graphite[50],
  danger: flame[600],
  dangerLit: flame[700],
  warning: sun[700],
  warningLit: sun[800],
  track: graphite[700],
  fill: highlighter[400],
  text: graphite[50],
  secondaryText: graphite[300],
  disabledText: graphite[300],
} as const;

/** What the kit has no role for. */
export const ROOM_INK = {
  /** Words and drawings on a light or a yellow key. */
  print: graphite[900],
  /** A panel's own edge, so a dark panel keeps its shape in a dark room. */
  edge: graphite[600],
  live: highlighter[400],
  liveLit: highlighter[300],
  /** Round a spot of ink. */
  ring: graphite[50],
} as const;

/**
 * Laid over the paper. The board engine draws on near-white, which is glare in
 * a headset; this brings it under #DADADA without touching the engine or the
 * picture a child saves.
 */
export const PAPER_SHADE = { color: palette.ink[900], opacity: 0.17 } as const;

export type RoomInk = keyof typeof ROOM_INK | 'shade';
/** The registered Viro material for each of them. */
export const roomMaterial = (name: RoomInk): string => `moyoRoom_${name}`;
