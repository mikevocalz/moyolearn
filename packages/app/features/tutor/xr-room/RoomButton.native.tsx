'use client';
// One key, at any size the layout asks for.
//
// The kit's own button has a fixed height, and a K–2 key is taller than it. So
// this is the kit's press and hover on a face whose size comes from
// `minHitSize`, with the word always drawn: ViroText has no accessibility
// label, so the word on the key is its only name.
//
// Comfort: only the pressed key dips. Reads no sensors.
// SOT: packages/ui/xr/room-layout.ts · packages/ui/xr/spatial-tokens.ts
// SOT-KEYWORDS: xr room button key hit size icon swatch selected viro ui

import { ViroNode, ViroPolygon, ViroUI, ViroUIPressable, ViroUIText } from '@reactvision/react-viro';
import { useInstanceStore, useStore } from '@acme/ui';
import { ROOM_PALETTE, textEms, wrapLines, XrIcon, type XrIconProps } from '@acme/ui/xr';

ViroUI.setTheme(ROOM_PALETTE);

/** A text em in metres, per point of the kit's font size. */
export const EM_M = 0.01 * ViroUI.TEXT_SCALE;
/** A text line in metres, per point: the kit's own line box. */
export const LINE_M = 0.013 * ViroUI.TEXT_SCALE;
const BOLD = 1.08;

export interface RoomButtonProps {
  label: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
  tone?: 'primary' | 'secondary' | 'danger';
  icon?: XrIconProps['name'];
  /** A registered material, shown as a dot of that ink. */
  swatch?: string;
  selected?: boolean;
  disabled?: boolean;
  fontSize?: number;
  onPress(): void;
}

const LABEL_INSET = 0.03;
/** How much of a key's height its label may take, beside a drawing or alone. */
const labelShare = (art: boolean): number => (art ? 0.34 : 0.72);

/** The label in one or two lines, at the largest size that fits. */
function fitLabel(label: string, width: number, height: number, want: number): { lines: string[]; size: number } {
  const sizeFor = (lines: string[]) => Math.min(
    want,
    width / (Math.max(...lines.map(textEms)) * EM_M * BOLD),
    height / (lines.length * LINE_M),
  );
  const one = [label];
  const two = wrapLines(label, Math.max(textEms(label) * 0.62, ...label.split(' ').map(textEms)));
  const best = two.length === 2 && sizeFor(two) > sizeFor(one) ? two : one;
  return { lines: best, size: Math.floor(sizeFor(best)) };
}

/** One size for a row of keys, so no key shouts because its word is short. */
export function rowFont(keys: readonly { label: string; width: number; art?: boolean }[], height: number, want = 36): number {
  return Math.min(want, ...keys.map(({ label, width, art }) => fitLabel(label, width - LABEL_INSET, height * labelShare(!!art), want).size));
}

export function RoomButton({
  label, width, height, x = 0, y = 0, tone = 'secondary', icon, swatch, selected = false, disabled = false, fontSize = 36, onPress,
}: RoomButtonProps) {
  const store = useInstanceStore(() => ({ hover: false }));
  const hover = useStore(store, (s) => s.hover) && !disabled;
  const { colors, materials } = ViroUI.useTheme();
  const layer = ViroUI.useLayer();
  const kind = selected ? 'primary' : tone;
  const face = disabled ? materials.track
    : kind === 'primary' ? (hover ? materials.buttonLit : materials.button)
    : kind === 'danger' ? (hover ? materials.dangerLit : materials.danger)
    : hover ? materials.controlLit : materials.control;
  const art = icon !== undefined || swatch !== undefined;
  const artSize = height * 0.4;
  const { lines, size } = fitLabel(label, width - LABEL_INSET, height * labelShare(art), fontSize);
  const lineH = size * LINE_M;
  const labelY = art ? -height * 0.25 : 0;
  return (
    <ViroUIPressable x={x} y={y} disabled={disabled} onPress={onPress} onHover={(on) => store.setState({ hover: on })}>
      <ViroPolygon highAccuracyEvents vertices={ViroUI.roundedRect(width, height, Math.min(0.045, height / 3))} holes={[]}
        materials={[face]} renderingOrder={layer.highlight} shadowCastingBitMask={0} />
      {/* Chosen is a bar as well as a colour, so it does not rest on hue. */}
      {selected ? (
        <ViroPolygon vertices={ViroUI.roundedRect(width * 0.4, 0.008, 0.0036)} holes={[]} position={[0, height / 2 - 0.014, 0.001]}
          materials={[materials.fill]} renderingOrder={layer.text} shadowCastingBitMask={0} ignoreEventHandling />
      ) : null}
      {icon ? (
        <XrIcon name={icon} size={artSize} muted={disabled} position={[0, height * 0.12, 0.002]} renderingOrder={layer.text} />
      ) : null}
      {swatch ? (
        <ViroNode position={[0, height * 0.12, 0.001]} ignoreEventHandling>
          <ViroPolygon vertices={ViroUI.circle(artSize / 2 + 0.006)} holes={[]} materials={[materials.ink]}
            renderingOrder={layer.highlight} shadowCastingBitMask={0} />
          <ViroPolygon vertices={ViroUI.circle(artSize / 2)} holes={[]} position={[0, 0, 0.001]} materials={[swatch]}
            renderingOrder={layer.text} shadowCastingBitMask={0} />
        </ViroNode>
      ) : null}
      {lines.map((line, i) => (
        <ViroNode key={i} position={[0, labelY + ((lines.length - 1) / 2 - i) * lineH, 0]}>
          <ViroUIText text={line} width={width} fontSize={size} lines={1} bold align="center" color={disabled ? colors.disabledText : colors.text} />
        </ViroNode>
      ))}
    </ViroUIPressable>
  );
}
