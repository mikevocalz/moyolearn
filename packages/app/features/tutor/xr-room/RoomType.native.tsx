'use client';
// Type and flat shapes for the room, at the weights the design asks for.
//
// The kit's text is one weight and its bold. The room needs a heavy one for the
// question and a medium one for keys, and the system face has them, so this is
// the kit's own text box with the weight let through.
//
// ViroText on Android draws the headset's system fonts only, so nothing here
// names a brand face.
// SOT: packages/ui/xr/room-palette.ts
// SOT-KEYWORDS: xr room text type weight font face shape material

import { ViroMaterials, ViroNode, ViroPolygon, ViroText, ViroUI } from '@reactvision/react-viro';
import { PANEL, PAPER_SHADE, ROOM_INK, ROOM_PALETTE, roomMaterial, textEms, type PanelFrame } from '@acme/ui/xr';

ViroUI.setTheme(ROOM_PALETTE);
ViroMaterials.createMaterials({
  ...Object.fromEntries((Object.keys(ROOM_INK) as (keyof typeof ROOM_INK)[]).map(
    (name) => [roomMaterial(name), { lightingModel: 'Constant', diffuseColor: ROOM_INK[name], cullMode: 'None' }],
  )),
  [roomMaterial('shade')]: {
    lightingModel: 'Constant', cullMode: 'None', blendMode: 'Alpha', writesToDepthBuffer: false,
    diffuseColor: `${PAPER_SHADE.color}${Math.round(PAPER_SHADE.opacity * 255).toString(16)}`,
  },
});

/** A text em in metres, per point of font size. */
export const EM_M = 0.01 * ViroUI.TEXT_SCALE;
/** A text line in metres, per point. */
export const LINE_M = 0.013 * ViroUI.TEXT_SCALE;

export interface RoomTextProps {
  text: string;
  /** The box; `x` and `y` are its centre. */
  width: number;
  x?: number;
  y?: number;
  z?: number;
  size: number;
  weight?: '400' | '500' | '700' | '900';
  align?: 'left' | 'center' | 'right';
  color?: string;
  order?: number;
}

/** One line of type. Whoever draws it has already broken the lines. */
export function RoomText({ text, width, x = 0, y = 0, z = 0.004, size, weight = '400', align = 'left', color = ROOM_PALETTE.text, order }: RoomTextProps) {
  const layer = ViroUI.useLayer();
  const s = ViroUI.TEXT_SCALE;
  return (
    <ViroText text={text} position={[x, y, z]} scale={[s, s, s]} width={width / s} height={size * 0.013} maxLines={1} textClipMode="None"
      renderingOrder={order ?? layer.text} shadowCastingBitMask={0} ignoreEventHandling
      style={{ fontFamily: 'sans-serif', fontSize: size, fontWeight: weight, color, textAlign: align, textAlignVertical: 'center' }} />
  );
}

export interface ShapeProps {
  points: [number, number][];
  material: string;
  position?: [number, number, number];
  order?: number;
  /** Left out, the shape is a drawing and rays pass through it. */
  solid?: boolean;
}

export function Shape({ points, material, position, order, solid = false }: ShapeProps) {
  const layer = ViroUI.useLayer();
  return (
    <ViroPolygon vertices={points} holes={[]} position={position} materials={[material]} renderingOrder={order ?? layer.highlight}
      shadowCastingBitMask={0} highAccuracyEvents={solid} ignoreEventHandling={!solid} />
  );
}

const EDGE = 0.003;

/** The shell every panel in the room is drawn on. */
export function Sheet({ width, height, y = 0, radius = PANEL.radius }: { width: number; height: number; y?: number; radius?: number }) {
  const { materials } = ViroUI.useTheme();
  const { card } = ViroUI.ORDER;
  return (
    <>
      <Shape points={ViroUI.roundedRect(width + EDGE * 2, height + EDGE * 2, radius + EDGE)} material={roomMaterial('edge')} position={[0, y, -0.002]} order={card} />
      <Shape solid points={ViroUI.roundedRect(width, height, radius)} material={materials.card} position={[0, y, 0]} order={card} />
    </>
  );
}

const TITLE = 44;
const STATUS = 30;

/** The title line: a name on the left, and how things stand on the right. */
export function PanelTitle({ frame, title, status }: { frame: PanelFrame; title: string; status?: string }) {
  const width = frame.inner - PANEL.textInset * 2;
  const room = width - textEms(title) * TITLE * EM_M - 0.03;
  const size = status ? Math.min(STATUS, Math.floor(room / (textEms(status) * EM_M))) : STATUS;
  return (
    <>
      <RoomText text={title} y={frame.titleY} width={width} size={TITLE} weight="700" />
      {status ? <RoomText text={status} y={frame.titleY} width={width} size={size} align="right" color={ROOM_PALETTE.secondaryText} /> : null}
    </>
  );
}

/** What a square corner has outside a rounded one, for the corner at (+x, +y). */
function cornerCut(radius: number, sx: 1 | -1, sy: 1 | -1): [number, number][] {
  const over = 0.002;
  const arc = Array.from({ length: 9 }, (_, i): [number, number] => {
    const a = (i / 8) * (Math.PI / 2);
    return [sx * (Math.cos(a) - 1) * radius, sy * (Math.sin(a) - 1) * radius];
  });
  return [[sx * over, -sy * radius], ...arc, [-sx * radius, sy * over], [sx * over, sy * over]];
}

/**
 * Over whatever draws the board's page, which is a bright square: the shade
 * that takes the glare off it, and four corners in the panel's own colour that
 * round it like everything else.
 */
export function PaperFinish({ width, height, y }: { width: number; height: number; y: number }) {
  const { materials } = ViroUI.useTheme();
  const layer = ViroUI.useLayer();
  const e = 0.001;
  return (
    <ViroNode position={[0, y, 0.008]} ignoreEventHandling>
      <Shape points={[[width / 2 + e, height / 2 + e], [-width / 2 - e, height / 2 + e], [-width / 2 - e, -height / 2 - e], [width / 2 + e, -height / 2 - e]]}
        material={roomMaterial('shade')} order={layer.highlight} />
      {([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([sx, sy]) => (
        <Shape key={`${sx}${sy}`} points={cornerCut(PANEL.innerRadius, sx, sy)} material={materials.card}
          position={[(sx * width) / 2, (sy * height) / 2, 0.001]} order={layer.text} />
      ))}
    </ViroNode>
  );
}

/** A spot of ink, ringed so that black still shows on a dark key. */
export function InkDisc({ size, ink, position }: { size: number; ink: string; position?: [number, number, number] }) {
  const layer = ViroUI.useLayer();
  return (
    <ViroNode position={position} ignoreEventHandling>
      <Shape points={ViroUI.circle(size / 2)} material={roomMaterial('ring')} order={layer.text} />
      <Shape points={ViroUI.circle(size / 2 - 0.005)} material={ink} position={[0, 0, 0.001]} order={layer.text} />
    </ViroNode>
  );
}
