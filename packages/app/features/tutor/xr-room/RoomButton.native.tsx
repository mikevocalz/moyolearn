'use client';
// One key, at any size the layout asks for.
//
// Most keys in the room are a drawing and a word with no box round them; the
// box appears under the ray. A box at rest means this is the next thing to do.
// The word is always drawn: ViroText has no accessibility label, so the word on
// the key is its only name.
//
// Comfort: only the pressed key dips. Reads no sensors.
// SOT: packages/ui/xr/room-palette.ts · packages/ui/xr/spatial-tokens.ts
// SOT-KEYWORDS: xr room button key hit size icon quiet paper live selected viro ui

import type { ReactNode } from 'react';
import { ViroNode, ViroUI, ViroUIPressable } from '@reactvision/react-viro';
import { useInstanceStore, useStore } from '@acme/ui';
import { ROOM_INK, ROOM_PALETTE, roomMaterial, textEms, wrapLines, XrIcon, type XrIconProps } from '@acme/ui/xr';
import { EM_M, LINE_M, RoomText, Shape } from './RoomType.native.tsx';

/**
 * `quiet` has no box at rest. `solid` is a graphite key. `lead` is the paper
 * key, one to a surface. `live` is on right now. `print` and `soft` are the
 * lead and the quiet key where the ground is paper.
 */
export type RoomTone = 'quiet' | 'solid' | 'lead' | 'live' | 'danger' | 'print' | 'soft';

export interface RoomButtonProps {
  label: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
  tone?: RoomTone;
  icon?: XrIconProps['name'];
  /** Drawn over the word (the default) or beside it. */
  beside?: boolean;
  /** This key's own drawing, in place of an icon; it is centred on the key. */
  art?: ReactNode;
  /** The word is marked as the one in use. */
  marked?: boolean;
  disabled?: boolean;
  fontSize?: number;
  onPress(): void;
}

const LABEL_INSET = 0.02;
const HEAVY = 1.06;
const LABEL_SIZE = 34;

const FACE: Record<RoomTone, { rest: string | null; lit: string; dark: boolean }> = {
  quiet: { rest: null, lit: 'controlLit', dark: false },
  solid: { rest: 'control', lit: 'controlLit', dark: false },
  lead: { rest: 'button', lit: 'buttonLit', dark: true },
  live: { rest: roomMaterial('live'), lit: roomMaterial('liveLit'), dark: true },
  danger: { rest: 'danger', lit: 'dangerLit', dark: false },
  print: { rest: roomMaterial('print'), lit: roomMaterial('printLit'), dark: false },
  soft: { rest: roomMaterial('soft'), lit: roomMaterial('softLit'), dark: true },
};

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
  label, width, height, x = 0, y = 0, tone = 'quiet', icon, beside = false, art, marked = false, disabled = false, fontSize = LABEL_SIZE, onPress,
}: RoomButtonProps) {
  const store = useInstanceStore(() => ({ hover: false }));
  const hover = useStore(store, (s) => s.hover) && !disabled;
  const { materials } = ViroUI.useTheme();
  const layer = ViroUI.useLayer();
  const { rest, lit, dark } = FACE[tone];
  const known = (name: string) => (materials as Record<string, string>)[name] ?? name;
  const onPaper = tone === 'print' || tone === 'soft';
  const boxed = rest !== null;
  /* An unavailable key loses its box, so it cannot be mistaken for the next step. */
  const face = disabled || (!boxed && !hover) ? null : known(hover ? lit : rest!);
  const over = icon !== undefined && !beside;
  const iconSize = beside ? fontSize * EM_M * 1.25 : Math.min(height * 0.42, 0.08);
  const drawn = art !== undefined;
  const aside = icon !== undefined && beside ? iconSize + 0.016 : 0;
  const { lines, size } = fitLabel(label, width - LABEL_INSET - aside, over || drawn ? height * 0.32 : height * 0.8, fontSize);
  const lineH = size * LINE_M;
  const labelY = over || drawn ? -height / 2 + height * 0.21 : 0;
  const words = Math.max(...lines.map(textEms)) * size * EM_M;
  const color = disabled ? (onPaper ? ROOM_INK.printQuiet : ROOM_PALETTE.disabledText) : dark || marked ? ROOM_INK.print : ROOM_PALETTE.text;
  return (
    <ViroUIPressable x={x} y={y} disabled={disabled} onPress={onPress} onHover={(on) => store.setState({ hover: on })}>
      <Shape solid points={ViroUI.roundedRect(width, height, Math.min(0.032, height / 3))} material={face ?? 'viroUIHit'} />
      {marked ? (
        <Shape points={ViroUI.roundedRect(Math.min(width - 0.006, words + 0.022), lineH * 1.02, 0.008)} material={roomMaterial('live')} position={[0, labelY, 0.002]} />
      ) : null}
      {icon ? (
        <XrIcon name={icon} size={iconSize} tint={disabled ? 'muted' : dark ? 'ink' : 'white'} renderingOrder={layer.text}
          position={over ? [0, height * 0.14, 0.003] : [-(words + aside) / 2 + iconSize / 2, 0, 0.003]} />
      ) : null}
      {art ? <ViroNode position={[0, 0, 0.001]} ignoreEventHandling>{art}</ViroNode> : null}
      {lines.map((line, i) => (
        <RoomText key={i} text={line} x={aside / 2} y={labelY + ((lines.length - 1) / 2 - i) * lineH} width={width} size={size}
          weight={boxed || marked ? '700' : '500'} align="center" color={color} />
      ))}
    </ViroUIPressable>
  );
}
