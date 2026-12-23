'use client';
// One key, at any size the layout asks for.
//
// Every key in the room is this one: the same box, the same corner, one set of
// icons, and one way each of being next, being on and being unavailable. The
// word is always drawn: ViroText has no accessibility label, so the word on the
// key is its only name.
//
// Comfort: only the pressed key dips. Reads no sensors.
// SOT: packages/ui/xr/room-palette.ts · packages/ui/xr/spatial-tokens.ts
// SOT-KEYWORDS: xr room button key hit size icon swatch lead live selected viro ui

import { ViroUI, ViroUIPressable } from '@reactvision/react-viro';
import { useInstanceStore, useStore } from '@acme/ui';
import { PANEL, ROOM_INK, ROOM_PALETTE, roomMaterial, textEms, wrapLines, XrIcon, type XrIconProps } from '@acme/ui/xr';
import { EM_M, InkDisc, LINE_M, RoomText, Shape } from './RoomType.native.tsx';

/** `lead` is the next thing to do, one to a panel. `live` is on right now. */
export type RoomTone = 'key' | 'lead' | 'live' | 'danger';

export interface RoomButtonProps {
  label: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
  tone?: RoomTone;
  icon?: XrIconProps['name'];
  /** A registered material, shown as a spot of that ink in place of an icon. */
  swatch?: string;
  /** The drawing goes over the word (the default) or beside it. */
  beside?: boolean;
  disabled?: boolean;
  fontSize?: number;
  radius?: number;
  onPress(): void;
}

const LABEL_INSET = 0.02;
const HEAVY = 1.06;
const LABEL_SIZE = 40;

/** The label in one or two lines, at the largest size that fits. */
function fitLabel(label: string, width: number, height: number, want: number): { lines: string[]; size: number } {
  const sizeFor = (lines: string[]) => Math.min(
    want,
    width / (Math.max(...lines.map(textEms)) * EM_M * HEAVY),
    height / (lines.length * LINE_M),
  );
  const one = [label];
  const two = wrapLines(label, Math.max(textEms(label) * 0.62, ...label.split(' ').map(textEms)));
  const best = two.length === 2 && sizeFor(two) > sizeFor(one) ? two : one;
  return { lines: best, size: Math.floor(sizeFor(best)) };
}

/** One size for a row of keys, so no key shouts because its word is short. */
export function rowFont(labels: readonly string[], width: number, want = LABEL_SIZE): number {
  return Math.min(want, ...labels.map((label) => fitLabel(label, width - LABEL_INSET, 1, want).size));
}

export function RoomButton({
  label, width, height, x = 0, y = 0, tone = 'key', icon, swatch, beside = false, disabled = false, fontSize = LABEL_SIZE, radius = PANEL.innerRadius, onPress,
}: RoomButtonProps) {
  const store = useInstanceStore(() => ({ hover: false }));
  const hover = useStore(store, (s) => s.hover) && !disabled;
  const { materials } = ViroUI.useTheme();
  const layer = ViroUI.useLayer();
  /* An unavailable key keeps its box, so the row keeps its shape. */
  const face = disabled ? materials.control : {
    key: hover ? materials.controlLit : materials.control,
    lead: hover ? materials.buttonLit : materials.button,
    live: roomMaterial(hover ? 'liveLit' : 'live'),
    danger: hover ? materials.dangerLit : materials.danger,
  }[tone];
  const dark = !disabled && (tone === 'lead' || tone === 'live');
  const drawn = icon !== undefined || swatch !== undefined;
  const over = drawn && !beside;
  const artSize = beside ? fontSize * EM_M * 1.25 : Math.min(height * 0.38, 0.075);
  const aside = drawn && beside ? artSize + 0.016 : 0;
  const { lines, size } = fitLabel(label, width - LABEL_INSET - aside, over ? height * 0.32 : height * 0.8, fontSize);
  const lineH = size * LINE_M;
  const labelY = over ? -height * 0.26 : 0;
  const words = Math.max(...lines.map(textEms)) * size * EM_M;
  const color = disabled ? ROOM_PALETTE.disabledText : dark ? ROOM_INK.print : ROOM_PALETTE.text;
  const at: [number, number, number] = over ? [0, height * 0.12, 0.003] : [-(words + aside) / 2 + artSize / 2, 0, 0.003];
  return (
    <ViroUIPressable x={x} y={y} disabled={disabled} onPress={onPress} onHover={(on) => store.setState({ hover: on })}>
      <Shape solid points={ViroUI.roundedRect(width, height, Math.min(radius, height / 2))} material={face} />
      {icon ? <XrIcon name={icon} size={artSize} tint={disabled ? 'muted' : dark ? 'ink' : 'light'} renderingOrder={layer.text} position={at} /> : null}
      {swatch ? <InkDisc size={artSize} ink={swatch} position={at} /> : null}
      {lines.map((line, i) => (
        <RoomText key={i} text={line} x={aside / 2} y={labelY + ((lines.length - 1) / 2 - i) * lineH} width={width} size={size}
          weight={over ? '500' : '700'} align="center" color={color} />
      ))}
    </ViroUIPressable>
  );
}
