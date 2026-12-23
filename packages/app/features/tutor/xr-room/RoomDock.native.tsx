'use client';
// The keys that belong to the room rather than to a panel, just below the
// eye line where a child can find them without turning.
//
// Leave and Recenter are always here and always work, whatever else is waiting.
//
// Comfort: fixed to the room, tipped to face the eye. Recenter moves the
// panels, never the child. Reads no sensors.
// SOT: packages/ui/xr/room-layout.ts
// SOT-KEYWORDS: xr dock leave ask recenter more pen save picture

import { ViroNode } from '@reactvision/react-viro';
import { DOCK, minHitSize, PANEL, ROOM, roomPose, type SpatialBand, type XrVector3 } from '@acme/ui/xr';
import { RoomButton, rowFont, type RoomButtonProps } from './RoomButton.native.tsx';
import { Sheet } from './RoomType.native.tsx';

/* The dock is nearer than the panels, so the same corner to the eye is a
   smaller one in metres. */
const NEAR = DOCK.distanceM / ROOM.calm.board.distanceM;
const PAD = PANEL.pad * NEAR;
const GAP = 0.012 * NEAR;
const LABEL = 24;

/** `span` is how many key widths it takes. */
export type DockKey = Omit<RoomButtonProps, 'width' | 'height' | 'x' | 'y'> & { id: string; span?: number };

export function RoomDock({ eye, yawDeg, band, rows }: { eye: XrVector3; yawDeg: number; band: SpatialBand; rows: readonly (readonly DockKey[])[] }) {
  const pose = roomPose(eye, yawDeg, DOCK);
  const key = minHitSize(DOCK.distanceM, false, band);
  const inner = DOCK.width - PAD * 2;
  const height = rows.length * key + (rows.length - 1) * GAP + PAD * 2;
  /* The first row keeps its place when a second one opens under it. */
  const first = key / 2 + PAD;
  return (
    <ViroNode position={pose.position} rotation={[0, pose.yawDeg, 0]}>
      <ViroNode rotation={[DOCK.pitchDeg, 0, 0]}>
        <Sheet width={DOCK.width} height={height} y={first - height / 2} radius={PANEL.radius * NEAR} />
        {rows.map((row, r) => {
          const spans = row.reduce((sum, item) => sum + (item.span ?? 1), 0);
          const unit = (inner - GAP * (row.length - 1)) / spans;
          const font = rowFont(row.filter((item) => !item.span).map((item) => item.label), unit, LABEL);
          let left = -inner / 2;
          return row.map(({ id, span = 1, ...item }) => {
            const width = unit * span;
            const x = left + width / 2;
            left += width + GAP;
            return <RoomButton key={id} fontSize={span > 1 ? 34 : font} radius={PANEL.innerRadius * NEAR} {...item} width={width} height={key} x={x} y={-r * (key + GAP)} />;
          });
        })}
      </ViroNode>
    </ViroNode>
  );
}
