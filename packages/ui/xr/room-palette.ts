// Moyo's colours for the ViroUI kit: the brand at night, from the token file.
// SOT: packages/theme/tokens.ts
// SOT-KEYWORDS: xr room palette viro ui theme plum lagoon contrast

import { palette } from '@acme/theme';

const { plum, lagoon, flame, sun } = palette;

/** Keys are `ViroUIPalette`'s; every pair is asserted in `room-palette.test.ts`. */
export const ROOM_PALETTE = {
  card: plum[900],
  panel: plum[800],
  control: plum[600],
  controlLit: plum[500],
  primary: lagoon[700],
  primaryLit: lagoon[800],
  danger: flame[600],
  dangerLit: flame[700],
  warning: sun[700],
  warningLit: sun[700],
  track: plum[700],
  fill: sun[400],
  text: '#FFFFFF',
  secondaryText: plum[200],
  disabledText: plum[200],
} as const;
