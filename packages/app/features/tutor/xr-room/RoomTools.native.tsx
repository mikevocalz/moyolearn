'use client';
// The pen, the marker, the eraser and the ink, drawn as things.
//
// A child picks a tool by its shape before they can read its name, and the tip
// wears the ink that is in it, so the colour is seen where it will come out.
// Flat shapes only: they stand in the tray like tools in a pot.
// SOT: packages/ui/xr/room-palette.ts · ./BoardPanel.native.tsx
// SOT-KEYWORDS: xr board tools pen marker eraser ink disc drawing tip colour

import { ViroNode, ViroUI } from '@reactvision/react-viro';
import type { WhiteboardTool } from '@acme/ui';
import { roomMaterial } from '@acme/ui/xr';
import { Shape } from './RoomType.native.tsx';

type Points = [number, number][];

/** A piece that tapers from one width to another, standing on `y`. */
const taper = (from: number, to: number, y: number, h: number): Points => [
  [from / 2, y], [to / 2, y + h], [-to / 2, y + h], [-from / 2, y],
];
const stand = (points: Points, y: number, h: number): Points => points.map(([x, py]) => [x, py + y + h / 2]);

/**
 * `height` is the whole tool, foot to tip, standing on its own origin. `lift`
 * is how much further it is out of the tray: the barrel shows more of itself
 * and the foot stays where it is.
 */
export function ToolArt({ tool, height: h, lift = 0, ink }: { tool: WhiteboardTool; height: number; lift?: number; ink: string }) {
  const layer = ViroUI.useLayer();
  const piece = (points: Points, material: string, z = 0.001) => <Shape points={points} material={material} position={[0, 0, z]} order={layer.text} />;
  const up = (share: number) => h * share + lift;
  const barrel = (width: number, top: number) => piece(stand(ViroUI.roundedRect(h * width, up(top), h * 0.05), 0, up(top)), roomMaterial('barrel'), 0.002);
  const band = (width: number, at: number, material: string) => piece(taper(h * width, h * width, up(at), h * 0.1), material, 0.003);
  if (tool === 'eraser') {
    return (
      <>
        {piece(stand(ViroUI.roundedRect(h * 0.54, h * 0.44, h * 0.15), up(0.5), h * 0.44), roomMaterial('rubber'))}
        {barrel(0.6, 0.64)}
        {band(0.6, 0.4, roomMaterial('sleeve'))}
      </>
    );
  }
  if (tool === 'highlight') {
    return (
      <>
        {barrel(0.52, 0.58)}
        {band(0.52, 0.34, ink)}
        {piece(taper(h * 0.44, h * 0.3, up(0.58), h * 0.15), roomMaterial('collar'))}
        {piece([[h * 0.15, up(0.73)], [h * 0.15, up(0.84)], [-h * 0.15, up(1)], [-h * 0.15, up(0.73)]], ink)}
      </>
    );
  }
  return (
    <>
      {barrel(0.42, 0.52)}
      {band(0.42, 0.28, ink)}
      {piece(taper(h * 0.42, h * 0.17, up(0.52), h * 0.28), roomMaterial('wood'))}
      {piece(taper(h * 0.17, h * 0.035, up(0.8), h * 0.2), ink)}
    </>
  );
}

/** A spot of ink, ringed so that black still shows on graphite. */
export function InkDisc({ size, ink, y = 0, chosen = false }: { size: number; ink: string; y?: number; chosen?: boolean }) {
  const layer = ViroUI.useLayer();
  return (
    <ViroNode position={[0, y, 0]}>
      <Shape points={ViroUI.circle(size / 2)} material={roomMaterial(chosen ? 'live' : 'barrel')} />
      <Shape points={ViroUI.circle(size / 2 - 0.0055)} material={ink} position={[0, 0, 0.001]} order={layer.text} />
    </ViroNode>
  );
}
