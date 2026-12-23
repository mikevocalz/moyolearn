'use client';
// The question, in the same shell as the board and the chat.
//
// What is asked is set as large as it will go. The skill is the panel's title,
// and the two keys sit in the row where every panel keeps its keys.
//
// While Natalie is thinking, those keys could only be refused, so they give way
// to Moyo's Rive rings: the motion is the answer to "did it hear me?".
//
// Comfort: only the rings move, and only while she is thinking. Reads no sensors.
// SOT: packages/ui/xr/room-lesson.ts · apps/mobile/src/native-3d/tutor-question-panel.tsx
// SOT-KEYWORDS: xr lesson panel question hint check rive rings busy compact

import type { ComponentType } from 'react';
import { ViroNode, ViroUI } from '@reactvision/react-viro';
import { LEAD_GAP, lessonSheet, PANEL, panelFrame, ROOM, ROOM_PALETTE, type SpatialBand, type XrVector3 } from '@acme/ui/xr';
import type { TutorXrLoaderArtProps } from '../tutor-xr-screen.types.ts';
import { RoomButton, type RoomButtonProps } from './RoomButton.native.tsx';
import { RoomPanel } from './RoomPanel.native.tsx';
import { EM_M, LINE_M, PanelTitle, RoomText, Shape, Sheet } from './RoomType.native.tsx';
import { useXrRoom } from './xr-room.store.ts';

const GAP = 0.012;
const SIZES = {
  calm: { body: 45, leads: [124, 110, 96, 84, 72, 60] },
  expanded: { body: 38, leads: [72, 64, 54, 46] },
};

export interface LessonPanelProps {
  eye: XrVector3;
  yawDeg: number;
  band: SpatialBand;
  /** The Rive rings, or null where they cannot run. */
  Art: ComponentType<TutorXrLoaderArtProps> | null;
  question: string;
  skill: string;
  enabled: boolean;
  busy: boolean;
  hasMarks: boolean;
  onHint(): void;
  onSubmit(): void;
}

type Key = Pick<RoomButtonProps, 'label' | 'tone' | 'icon' | 'beside' | 'disabled' | 'onPress'>;

export function LessonPanel({ eye, yawDeg, band, Art, question, skill, enabled, busy, hasMarks, onHint, onSubmit }: LessonPanelProps) {
  const expanded = useXrRoom((s) => s.expanded);
  const page = useXrRoom((s) => s.lessonPage);
  const { distanceM } = ROOM[expanded ? 'expanded' : 'calm'].lesson;
  const { body: bodySize, leads } = SIZES[expanded ? 'expanded' : 'calm'];
  return (
    <RoomPanel id="lesson" eye={eye} yawDeg={yawDeg} minWidth={0.55}>
      {({ width, height }) => {
        const set = (keyRows: number) => {
          const frame = panelFrame(width, height, distanceM, band, keyRows);
          const text = frame.inner - PANEL.textInset * 2;
          return { frame, text, sheet: lessonSheet(question || 'Ask Natalie about your work.', {
            width: text, height: frame.body.height - PANEL.textTop, em: EM_M, line: LINE_M, leadSizes: leads, bodySize,
          }, page) };
        };
        /* Beside a bigger board it is there to be read, so its keys give way. */
        const plain = set(expanded ? 0 : 1);
        const { frame, text, sheet } = expanded && plain.sheet.pages > 1 ? set(1) : plain;
        const next = (sheet.page + 1) % sheet.pages;
        const keys: Key[] = [
          ...(expanded ? [] : [{ label: 'Hint', icon: 'lightbulb', beside: true, disabled: !enabled, onPress: onHint } satisfies Key]),
          ...(sheet.pages > 1 ? [{ label: next === 0 ? 'Back to the start' : 'Read on', onPress: () => useXrRoom.setState({ lessonPage: next }) } satisfies Key] : []),
          ...(expanded ? [] : [{ label: 'Check my board', tone: 'lead', disabled: !enabled || !hasMarks, onPress: onSubmit } satisfies Key]),
        ];
        /* The key that sends the work is wider than the one that asks for help. */
        const spans = keys.map((item) => (item.tone === 'lead' ? 1.7 : 1));
        const unit = (frame.inner - GAP * (keys.length - 1)) / spans.reduce((a, b) => a + b, 0);
        const leadH = sheet.leadSize * LINE_M;
        const top = frame.body.top - PANEL.textTop;
        const bodyTop = top - sheet.lead.length * leadH - (sheet.lead.length ? bodySize * LINE_M * LEAD_GAP : 0);
        let left = -frame.inner / 2;
        return (
          <>
            <Sheet width={width} height={height} />
            <PanelTitle frame={frame} title={skill || 'Your lesson'} />
            {sheet.lead.map((line, i) => (
              <RoomText key={`lead${i}`} text={line} y={top - leadH * (i + 0.5)} width={text} size={sheet.leadSize} weight="900" />
            ))}
            {sheet.body.map((line, i) => (
              <RoomText key={`body${i}`} text={line} y={bodyTop - bodySize * LINE_M * (i + 0.5)} width={text} size={bodySize}
                color={sheet.lead.length ? ROOM_PALETTE.secondaryText : ROOM_PALETTE.text} />
            ))}
            {busy && !expanded ? <Thinking width={frame.inner} height={frame.key} y={frame.keysY} Art={Art} /> : keys.map((item, i) => {
              const w = unit * spans[i]!;
              const x = left + w / 2;
              left += w + GAP;
              return <RoomButton key={item.label} {...item} width={w} height={frame.key} x={x} y={frame.keysY} />;
            })}
          </>
        );
      }}
    </RoomPanel>
  );
}

function Thinking({ width, height, y, Art }: { width: number; height: number; y: number; Art: LessonPanelProps['Art'] }) {
  const { materials } = ViroUI.useTheme();
  return (
    <ViroNode position={[0, y, 0]}>
      <Shape points={ViroUI.roundedRect(width, height, PANEL.innerRadius)} material={materials.control} position={[0, 0, 0.001]} />
      {Art ? <ViroNode position={[-width / 2 + height * 0.62, 0, 0.003]}><Art part="rings" height={height * 0.86} /></ViroNode> : null}
      <RoomText text="Natalie is thinking" x={height * 0.55} width={width - height * 1.3} size={40} weight="700" />
    </ViroNode>
  );
}
