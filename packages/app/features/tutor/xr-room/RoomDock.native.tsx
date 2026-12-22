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

import { ViroNode, ViroPolygon, ViroUI } from '@reactvision/react-viro';
import { DOCK, minHitSize, roomPose, type SpatialBand, type XrVector3 } from '@acme/ui/xr';
import { RoomButton, rowFont, type RoomButtonProps } from './RoomButton.native.tsx';

const PAD = 0.025;
const GAP = 0.018;

/** `span` is how many key widths it takes. */
export type DockKey = Omit<RoomButtonProps, 'width' | 'height' | 'x' | 'y'> & { id: string; span?: number };

export function RoomDock({ eye, yawDeg, band, rows }: { eye: XrVector3; yawDeg: number; band: SpatialBand; rows: readonly (readonly DockKey[])[] }) {
  const { materials } = ViroUI.useTheme();
  const pose = roomPose(eye, yawDeg, DOCK);
  const key = minHitSize(DOCK.distanceM, false, band);
  const inner = DOCK.width - PAD * 2;
  const height = rows.length * key + (rows.length - 1) * GAP + PAD * 2;
  /* The first row keeps its place when a second one opens under it. */
  const first = key / 2 + PAD;
  return (
    <ViroNode position={pose.position} rotation={[0, pose.yawDeg, 0]}>
      <ViroNode rotation={[DOCK.pitchDeg, 0, 0]}>
        <ViroPolygon highAccuracyEvents vertices={ViroUI.roundedRect(DOCK.width, height, 0.05)} holes={[]} position={[0, first - height / 2, 0]}
          materials={[materials.card]} renderingOrder={ViroUI.ORDER.card} shadowCastingBitMask={0} />
        {rows.map((keys, row) => {
          const spans = keys.reduce((sum, k) => sum + (k.span ?? 1), 0);
          const unit = (inner - GAP * (spans - 1)) / spans;
          const font = rowFont(keys.map((k) => ({ label: k.label, width: unit * (k.span ?? 1) })), key);
          let left = -inner / 2;
          return keys.map(({ id, span = 1, ...rest }) => {
            const width = unit * span + GAP * (span - 1);
            const x = left + width / 2;
            left += width + GAP;
            return <RoomButton key={id} fontSize={font} {...rest} width={width} height={key} x={x} y={-row * (key + GAP)} />;
          });
        })}
      </ViroNode>
    </ViroNode>
  );
}
