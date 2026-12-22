'use client';
// The question, inside the same panel as everything else in the room.
//
// On Quest and PICO the face is Moyo's own Rive lesson. Where that art cannot
// run, and while the board is expanded, the question is drawn as words, so a
// child never loses sight of what they are working on.
//
// Comfort: nothing here moves on its own. Reads no sensors.
// SOT: apps/mobile/src/native-3d/tutor-question-panel.tsx · ./RoomPanel.native.tsx
// SOT-KEYWORDS: xr lesson panel rive question fallback hint submit compact

import type { ComponentType } from 'react';
import { ViroNode, ViroUI, ViroUIText } from '@reactvision/react-viro';
import { keyRow, minHitSize, questionPages, ROOM, wrapLines, type SpatialBand, type XrVector3 } from '@acme/ui/xr';
import type { TutorXrLessonArtProps } from '../tutor-xr-screen.types.ts';
import { EM_M, LINE_M, RoomButton } from './RoomButton.native.tsx';
import { RoomPanel } from './RoomPanel.native.tsx';
import { useXrRoom } from './xr-room.store.ts';

const FONT = 48;
const PAD = 0.045;

export interface LessonPanelProps extends Omit<TutorXrLessonArtProps, 'width' | 'height' | 'onError' | 'page' | 'pages' | 'onPage'> {
  eye: XrVector3;
  yawDeg: number;
  band: SpatialBand;
  Art: ComponentType<TutorXrLessonArtProps> | null;
}

const ASK_FIRST = 'Ask Natalie about your work.';

export function LessonPanel({ eye, yawDeg, band, Art, ...lesson }: LessonPanelProps) {
  const expanded = useXrRoom((s) => s.expanded);
  const moving = useXrRoom((s) => s.moving === 'lesson');
  const failed = useXrRoom((s) => s.lessonArtFailed);
  const wanted = useXrRoom((s) => s.lessonPage);
  const showArt = Art !== null && !failed && !expanded;
  const turn = (page: number) => useXrRoom.setState({ lessonPage: page });
  const question = lesson.question || ASK_FIRST;
  const artPages = questionPages(question);
  return (
    <RoomPanel id="lesson" eye={eye} yawDeg={yawDeg} title="Your lesson" subtitle={lesson.skill} minWidth={0.55}>
      {({ width, height }) => (
        <>
          {/* Hidden, not unmounted: a Rive runtime is not rebuilt for a glance at a bigger board. */}
          {Art !== null && !failed ? (
            <ViroNode visible={showArt}>
              <Art {...lesson} width={width - PAD} height={height - PAD} enabled={lesson.enabled && showArt && !moving}
                page={Math.min(wanted, artPages.length - 1)} pages={artPages} onPage={turn}
                onError={() => useXrRoom.setState({ lessonArtFailed: true })} />
            </ViroNode>
          ) : null}
          {showArt ? null : (
            <LessonWords {...lesson} question={question} band={band} width={width} height={height} keys={!expanded} page={wanted} onPage={turn} />
          )}
        </>
      )}
    </RoomPanel>
  );
}

function LessonWords({ question, band, width, height, keys, page, onPage, enabled, busy, hasMarks, onHint, onSubmit }: {
  question: string; band: SpatialBand; width: number; height: number; keys: boolean; page: number; onPage(page: number): void;
} & Pick<TutorXrLessonArtProps, 'enabled' | 'busy' | 'hasMarks' | 'onHint' | 'onSubmit'>) {
  const { colors } = ViroUI.useTheme();
  const inner = width - PAD * 2;
  const key = minHitSize(ROOM.calm.lesson.distanceM, false, band);
  const lines = wrapLines(question, inner / (FONT * EM_M));
  const roomFor = (strip: boolean) => Math.max(1, Math.floor((height - PAD * 2 - (strip ? key + 0.02 : 0)) / (FONT * LINE_M)));
  const strip = keys || lines.length > roomFor(false);
  const perPage = roomFor(strip);
  const pages = Math.ceil(lines.length / perPage) || 1;
  const at = Math.min(page, pages - 1);
  const buttons = [
    ...(keys ? [
      { label: 'Give me a hint', disabled: !enabled || busy, onPress: onHint },
      { label: 'Check my board', disabled: !enabled || busy || !hasMarks, onPress: onSubmit },
    ] : []),
    ...(pages > 1 ? [{ label: at + 1 < pages ? 'Read on' : 'Back to the start', disabled: false, onPress: () => onPage((at + 1) % pages) }] : []),
  ];
  const row = keyRow(inner, inner / Math.max(1, buttons.length) - 0.03, buttons.length);
  return (
    <>
      {lines.slice(at * perPage, (at + 1) * perPage).map((line, i) => (
        <ViroNode key={i} position={[0, height / 2 - PAD - FONT * LINE_M * (i + 0.5), 0]}>
          <ViroUIText text={line} width={inner} fontSize={FONT} lines={1} color={colors.text} />
        </ViroNode>
      ))}
      {buttons.map((button, i) => (
        <RoomButton key={button.label} {...button} width={row.keyWidth} height={key} x={row.x(i)} y={-height / 2 + PAD + key / 2} />
      ))}
    </>
  );
}
