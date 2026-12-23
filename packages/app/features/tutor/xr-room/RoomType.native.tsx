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

import { ViroMaterials, ViroPolygon, ViroText, ViroUI } from '@reactvision/react-viro';
import { ROOM_INK, ROOM_PALETTE, roomMaterial, type RoomInk } from '@acme/ui/xr';

ViroUI.setTheme(ROOM_PALETTE);
ViroMaterials.createMaterials(Object.fromEntries(
  (Object.keys(ROOM_INK) as RoomInk[]).map((name) => [roomMaterial(name), { lightingModel: 'Constant', diffuseColor: ROOM_INK[name], cullMode: 'None' }]),
));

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

/** Paper is cut square and tools are rounded, so the two are told apart by feel. */
const PAPER_RADIUS = 0.008;
const EDGE = 0.0035;

/** The cut edge of a sheet, which keeps its outline against a pale wall. */
export function PaperEdge({ width, height, y = 0 }: { width: number; height: number; y?: number }) {
  return (
    <Shape points={ViroUI.roundedRect(width + EDGE * 2, height + EDGE * 2, PAPER_RADIUS)} material={roomMaterial('sheetEdge')}
      position={[0, y, -0.002]} order={ViroUI.ORDER.card} />
  );
}

/** A sheet of paper, or a slab of graphite. */
export function Sheet({ width, height, y = 0, radius = 0.045, paper = false }: { width: number; height: number; y?: number; radius?: number; paper?: boolean }) {
  const { materials } = ViroUI.useTheme();
  return (
    <>
      {paper ? <PaperEdge width={width} height={height} y={y} /> : null}
      <Shape solid points={ViroUI.roundedRect(width, height, paper ? PAPER_RADIUS : radius)} material={paper ? roomMaterial('sheet') : materials.card}
        position={[0, y, 0]} order={ViroUI.ORDER.card} />
    </>
  );
}
