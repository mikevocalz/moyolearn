// A drawn icon on a spatial key, named without the art it resolves to.
// SOT: packages/ui/xr/premium/icon-atlas/icons.ts
// SOT-KEYWORDS: xr icon types platform neutral

export interface XrIconProps {
  name: 'pencil' | 'highlighter' | 'eraser' | 'undo-2' | 'redo-2' | 'trash-2';
  /** Edge length in metres. */
  size: number;
  /** Dimmed, for a key that cannot be pressed yet. */
  muted?: boolean;
  position?: [number, number, number];
  /** A key's own layer: without it the panel behind draws over the icon. */
  renderingOrder?: number;
}
