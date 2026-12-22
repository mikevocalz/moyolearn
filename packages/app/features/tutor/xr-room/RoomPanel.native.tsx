'use client';
// The one way a panel stands in the tutor room.
//
// `SpatialPanel` owns the face, the grab bar, the corner handles and the move;
// this places it from the room's layout, remembers where the child left it, and
// turns it back toward them when they let go. Nothing in the room wraps a panel
// in another panel or adds a second grip.
//
// Comfort: panels move only in the child's hand, and never while a layout
// changes: a new arrangement is a cut, not a flight. Reads no sensors.
// SOT: packages/ui/xr/room-layout.ts · ./xr-room.store.ts · @viro-external/ui SpatialPanel
// SOT-KEYWORDS: xr room spatial panel move resize expand header action viro external

import type { ReactNode } from 'react';
import { SpatialPanel, type PanelHeaderAction } from '@viro-external/ui';
import { ROOM, roomPose, yawToward, type RoomPanelId, type XrVector3 } from '@acme/ui/xr';
import { useXrRoom } from './xr-room.store.ts';

/** For content that lives in the app, which does not depend on viro-external. */
export { usePanelNodeWorld } from '@viro-external/ui';

/** Too small to see, enough for the panel to drop a corner-dragged size. */
const RESIZE_RESET_M = 1e-5;

export function RoomPanel({ id, eye, yawDeg, title, subtitle, minWidth, headerActions, children }: {
  id: RoomPanelId;
  eye: XrVector3;
  yawDeg: number;
  title: string;
  subtitle?: string;
  minWidth: number;
  headerActions?: PanelHeaderAction[];
  children(size: { width: number; height: number }): ReactNode;
}) {
  const expanded = useXrRoom((s) => s.expanded);
  const moved = useXrRoom((s) => s.moved[id]);
  const arrangement = useXrRoom((s) => s.arrangement);
  const station = ROOM[expanded ? 'expanded' : 'calm'][id];
  const pose = moved ?? roomPose(eye, yawDeg, station);
  return (
    <SpatialPanel
      title={title}
      subtitle={subtitle}
      position={pose.position}
      rotation={[0, pose.yawDeg, 0]}
      worldOrigin={{ headPosition: [eye[0], eye[1], eye[2]], headYawDeg: yawDeg }}
      width={station.width + (arrangement % 2) * RESIZE_RESET_M}
      height={station.height}
      minWidth={Math.min(minWidth, station.width)}
      movable
      resizable
      showPinAction={false}
      showCloseAction={false}
      headerActions={headerActions}
      onMoveStart={() => useXrRoom.getState().grab(id)}
      onMoveEnd={(at) => useXrRoom.getState().drop(id, {
        position: [at[0], at[1], at[2]],
        yawDeg: yawToward(eye, [at[0], at[1], at[2]], pose.yawDeg),
      })}
    >
      {children}
    </SpatialPanel>
  );
}
