// A drawn icon on a spatial key, named without the art it resolves to.
// SOT: packages/ui/xr/premium/icon-atlas/icons.ts
// SOT-KEYWORDS: xr icon types platform neutral

export interface XrIconProps {
  name: 'undo-2' | 'redo-2' | 'trash-2' | 'maximize-2' | 'minimize-2' | 'mic' | 'square' | 'log-out' | 'locate-fixed' | 'ellipsis' | 'lightbulb' | 'check';
  /** Edge length in metres. */
  size: number;
  /** White on graphite, ink on paper, muted for a key that cannot be pressed. */
  tint?: 'white' | 'ink' | 'muted';
  position?: [number, number, number];
  /** A key's own layer: without it the panel behind draws over the icon. */
  renderingOrder?: number;
}
