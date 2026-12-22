'use client';
// Nobody walks into half a room.
//
// The contents suspend on the store's gate, and what a child sees meanwhile is
// Moyo's own Rive loader. Natalie is NOT inside this boundary: she has to be
// mounted to load, so the scene mounts her beside it, too small to see, and the
// gate opens once her model is in the scene.
//
// The way back to the lesson is here from the first frame. If the wait runs
// long there is a way in without her, and she joins when she arrives.
//
// Comfort: a cut from loader to room, in the same place and at the same
// distance. Reads no sensors.
// SOT: ./xr-room.store.ts · apps/mobile/src/native-3d/tutor-question-panel.tsx
// SOT-KEYWORDS: xr room gate suspense use rive preloader natalie loading fallback

import { Suspense, use, useEffect, type ComponentType, type ReactNode } from 'react';
import { ViroNode, ViroSpinner, ViroUI, ViroUICard, ViroUISlot, ViroUIText } from '@reactvision/react-viro';
import { minHitSize, PRELOADER, roomPose, XR_MATERIAL, type SpatialBand, type XrVector3 } from '@acme/ui/xr';
import type { TutorXrLoaderArtProps } from '../tutor-xr-screen.types.ts';
import { RoomButton } from './RoomButton.native.tsx';
import { roomIsReady, useXrRoom } from './xr-room.store.ts';

/** Long enough to read as a door opening rather than a flicker. */
const HOLD_MS = 900;
/** When a slow headset earns a way in without her. */
const SLOW_MS = 30_000;
/** Lesson art that has not answered by now is drawn as words instead. */
const LESSON_CAP_MS = 8_000;

const later = (run: () => void, ms: number) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export function RoomGate({ children, ...loader }: LoaderProps & { children: ReactNode }) {
  const ready = useXrRoom(roomIsReady);
  const attempt = useXrRoom((s) => s.attempt);
  useEffect(() => later(() => useXrRoom.getState().settleLesson(), LESSON_CAP_MS), []);
  useEffect(() => later(() => useXrRoom.getState().setSlow(), SLOW_MS), []);
  useEffect(() => (ready ? later(() => useXrRoom.getState().openRoom(), HOLD_MS) : undefined), [ready, attempt]);
  return (
    <Suspense fallback={<RoomLoader {...loader} />}>
      <OpenRoom>{children}</OpenRoom>
    </Suspense>
  );
}

function OpenRoom({ children }: { children: ReactNode }) {
  use(useXrRoom((s) => s.gate));
  return children;
}

interface LoaderProps {
  eye: XrVector3;
  yawDeg: number;
  band: SpatialBand;
  /** The Rive loader, or null where it cannot run. */
  Art: ComponentType<TutorXrLoaderArtProps> | null;
  onExit(): void;
}

function RoomLoader({ eye, yawDeg, band, Art, onExit }: LoaderProps) {
  const natalie = useXrRoom((s) => s.natalie);
  const slow = useXrRoom((s) => s.slow);
  const { colors } = ViroUI.useTheme();
  const pose = roomPose(eye, yawDeg, PRELOADER);
  const { width } = PRELOADER;
  const key = minHitSize(PRELOADER.distanceM, false, band);
  const height = PRELOADER.height + (key - 0.14);
  const artH = 0.4;
  const line = natalie === 'loading'
    ? slow ? 'Natalie is taking longer than usual.' : 'Natalie is on her way.'
    : 'Here we go.';
  const keys = slow && natalie === 'loading' ? 2 : 1;
  const keyW = keys === 2 ? 0.52 : 0.6;
  return (
    <ViroNode position={pose.position} rotation={[0, pose.yawDeg, 0]}>
      <ViroUICard width={width} height={height}>
        <ViroUISlot height={height}>
          <ViroNode position={[0, height / 2 - 0.05 - artH / 2, 0.004]}>
            {Art ? <Art height={artH} /> : (
              <ViroSpinner type="light" materials={[XR_MATERIAL.spinner]} scale={[0.25, 0.25, 0.25]} renderingOrder={ViroUI.ORDER.highlight} ignoreEventHandling />
            )}
          </ViroNode>
          <ViroUIText text={line} width={width - 0.14} y={height / 2 - 0.05 - artH - 0.05} lines={1} align="center" color={colors.text} />
          <RoomButton label="Back to lesson" width={keyW} height={key} x={keys === 2 ? -keyW / 2 - 0.02 : 0} y={-height / 2 + 0.05 + key / 2} onPress={onExit} />
          {keys === 2 ? (
            <RoomButton label="Start without Natalie" tone="primary" width={keyW} height={key} x={keyW / 2 + 0.02} y={-height / 2 + 0.05 + key / 2}
              onPress={() => useXrRoom.getState().openRoom()} />
          ) : null}
        </ViroUISlot>
      </ViroUICard>
    </ViroNode>
  );
}
