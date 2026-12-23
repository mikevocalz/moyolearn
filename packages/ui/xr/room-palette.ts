// The tutor room's colours: graphite tools, paper, and one highlighter.
//
// The child's work is the brightest thing in the room, so the tools around it
// are Moyo's warm neutrals and carry no hue. Yellow is kept for one meaning:
// this is on right now. It marks the tool in the hand, the ink in the pen, the
// sentence Natalie is saying and the open microphone, and nothing else.
// SOT: packages/theme/tokens.ts
// SOT-KEYWORDS: xr room palette viro ui theme graphite paper highlighter ink contrast

import { palette } from '@acme/theme';

const { ink, burgundy: highlighter, ember, flame, sun } = palette;

/** Keys are `ViroUIPalette`'s; every pair is asserted in `room-palette.test.ts`. */
export const ROOM_PALETTE = {
  card: ink[900],
  panel: ink[800],
  control: ink[700],
  controlLit: ink[600],
  primary: ink[50],
  primaryLit: palette.white,
  danger: flame[600],
  dangerLit: flame[700],
  warning: sun[700],
  warningLit: sun[800],
  track: ink[800],
  fill: highlighter[400],
  text: ink[50],
  secondaryText: ink[300],
  disabledText: ink[400],
} as const;

/** What the kit has no role for: paper, what is printed on it, and the tools. */
export const ROOM_INK = {
  /** Text and drawings on paper or on yellow. */
  print: ink[900],
  /** Second-order print: the skill, the rest of a question. */
  printQuiet: ink[600],
  sheet: ink[50],
  /** The sheet's cut edge, so paper keeps its outline against a pale wall. */
  sheetEdge: ink[300],
  soft: ink[200],
  softLit: ink[300],
  printLit: ink[700],
  live: highlighter[400],
  liveLit: highlighter[300],
  barrel: ink[100],
  collar: ink[400],
  wood: ink[300],
  rubber: ember[400],
  sleeve: ember[600],
} as const;

export type RoomInk = keyof typeof ROOM_INK;
/** The registered Viro material for each of them. */
export const roomMaterial = (name: RoomInk): string => `moyoRoom_${name}`;
