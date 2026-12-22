'use client';
// One icon from the baked atlas. The tint is in the PNG, because ViroImage has
// no tint of its own.
// SOT: packages/ui/xr/premium/icon-atlas/icons.ts
// SOT-KEYWORDS: xr icon viro image atlas

import { ViroImage } from '@reactvision/react-viro';
import { ICON_PNG } from './premium/icon-atlas/icons.ts';
import type { XrIconProps } from './XrIcon.types.ts';

export function XrIcon({ name, size, muted = false, position, renderingOrder }: XrIconProps) {
  return (
    <ViroImage source={ICON_PNG[name][muted ? 'muted' : 'white']} width={size} height={size} position={position}
      resizeMode="ScaleToFit" mipmap renderingOrder={renderingOrder} ignoreEventHandling />
  );
}
