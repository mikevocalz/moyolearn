'use client';
// The one way a panel stands in the tutor room.
//
// `SpatialPanel` owns the grab bar, the corner handles and the move; this
// places it from the room's layout, remembers where the child left it, and turns
// it back toward them when they let go. Each panel draws its own face, so there
// is no title strip floating over it, and nothing in the room wraps a panel in
// another panel or adds a second grip.
//
// NOTHING COVERS NATALIE. A panel dropped over her, or stretched until it
// reaches her, comes to rest beside her instead (`clearOfNatalie`), and the
// neighbours a stretched panel would cover move along (`stepAside`). A panel the
// child puts down on another one stays there: that is where they put it.
//
// Comfort: panels move only in the child's hand, or once, as a cut, to clear
// her; a new arrangement is a cut and not a flight. Reads no sensors.
// SOT: packages/ui/xr/room-layout.ts · ./xr-room.store.ts · @viro-external/ui SpatialPanel
// SOT-KEYWORDS: xr room spatial panel move resize clear natalie viro external

import { useEffect, useRef, type ReactNode } from 'react';
import { ViroNode } from '@reactvision/react-viro';
import { SpatialPanel, usePanelNodeWorld } from '@viro-external/ui';
import { clearOfNatalie, ROOM, roomPose, stepAside, yawToward, type RoomPanelId, type RoomPose, type XrVector3 } from '@acme/ui/xr';
import { useXrRoom } from './xr-room.store.ts';

/** Too small to see, enough for the panel to drop a corner-dragged size. */
const RESIZE_RESET_M = 1e-5;
/** A corner this long at rest has been let go of; the kit does not say so. */
const RESIZE_REST_MS = 400;
const IDS: readonly RoomPanelId[] = ['lesson', 'board', 'chat'];
const ORIGIN: [number, number, number] = [0, 0, 0];

/** Reports where the panel's middle is, which a corner drag moves on its own. */
function PanelMiddle({ onWorld }: { onWorld(world: readonly number[] | null): void }) {
  const { node, refresh, world } = usePanelNodeWorld(true, { position: ORIGIN });
  useEffect(() => { onWorld(world ?? null); }, [onWorld, world]);
  return <ViroNode ref={node} position={ORIGIN} onTransformUpdate={refresh} />;
}

export function RoomPanel({ id, eye, yawDeg, minWidth, children }: {
  id: RoomPanelId;
  eye: XrVector3;
  yawDeg: number;
  minWidth: number;
  children(size: { width: number; height: number }): ReactNode;
}) {
  const expanded = useXrRoom((s) => s.expanded);
  const moved = useXrRoom((s) => s.moved[id]);
  const sized = useXrRoom((s) => s.sized[id]);
  const arrangement = useXrRoom((s) => s.arrangement);
  const room = ROOM[expanded ? 'expanded' : 'calm'];
  const carried = useXrRoom((s) => s.her);
  const her = carried ?? room.natalie;
  const station = room[id];
  const pose = moved ?? roomPose(eye, yawDeg, station);
  const authored = sized ?? station;

  const live = useRef({ width: authored.width, height: authored.height, world: null as readonly number[] | null });
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onWorld = useRef((world: readonly number[] | null) => { live.current.world = world; }).current;
  useEffect(() => {
    live.current.width = authored.width;
    live.current.height = authored.height;
  }, [authored.width, authored.height, arrangement]);
  useEffect(() => () => clearTimeout(rest.current), [arrangement]);

  const clear = (at: RoomPose) => clearOfNatalie(eye, yawDeg, her, at, live.current.width);
  const onResize = (width: number, height: number) => {
    live.current.width = width;
    live.current.height = height;
    clearTimeout(rest.current);
    rest.current = setTimeout(() => {
      const { world: m, width: w, height: h } = live.current;
      if (m === null) return;
      const { moved: places, sized: sizes, settle } = useXrRoom.getState();
      const grown = { pose: clear({ position: [m[12]!, m[13]!, m[14]!], yawDeg: pose.yawDeg }), width: w };
      const poses: Partial<Record<RoomPanelId, RoomPose>> = { [id]: grown.pose };
      for (const other of IDS) {
        if (other === id) continue;
        const from = places[other] ?? roomPose(eye, yawDeg, room[other]);
        const to = stepAside(eye, yawDeg, her, grown, { pose: from, width: (sizes[other] ?? room[other]).width });
        if (to !== from) poses[other] = to;
      }
      settle(id, { width: w, height: h }, poses);
    }, RESIZE_REST_MS);
  };

  return (
    <SpatialPanel
      variant="transparent"
      position={pose.position}
      rotation={[0, pose.yawDeg, 0]}
      worldOrigin={{ headPosition: [eye[0], eye[1], eye[2]], headYawDeg: yawDeg }}
      width={authored.width + ((arrangement % 2) + (sized ? 2 + 2 * (sized.turn % 2) : 0)) * RESIZE_RESET_M}
      height={authored.height}
      minWidth={Math.min(minWidth, station.width)}
      movable
      resizable
      showPinAction={false}
      showCloseAction={false}
      onResize={onResize}
      onMoveStart={() => useXrRoom.getState().grab(id)}
      onMoveEnd={(at) => {
        const position: [number, number, number] = [at[0], at[1], at[2]];
        useXrRoom.getState().drop(id, clear({ position, yawDeg: yawToward(eye, position, pose.yawDeg) }));
      }}
    >
      {(size) => (
        <>
          <PanelMiddle onWorld={onWorld} />
          {children(size)}
        </>
      )}
    </SpatialPanel>
  );
}
