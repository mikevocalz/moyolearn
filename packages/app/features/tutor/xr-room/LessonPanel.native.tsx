'use client';
// The question, on a sheet of its own.
//
// It is paper like the board, because it is something to work from rather than
// something to operate. What is asked is set as large as it will go; the two
// keys at the foot are the only other things on the sheet.
//
// While Natalie is thinking, those keys could only be refused, so they give way
// to Moyo's Rive rings: the motion is the answer to "did it hear me?".
//
// Comfort: only the rings move, and only while she is thinking. Reads no sensors.
// SOT: packages/ui/xr/room-lesson.ts · apps/mobile/src/native-3d/tutor-question-panel.tsx
// SOT-KEYWORDS: xr lesson panel question sheet paper hint check rive rings busy compact

import type { ComponentType } from 'react';
import { ViroNode, ViroUI } from '@reactvision/react-viro';
import { LEAD_GAP, lessonSheet, minHitSize, ROOM, ROOM_INK, type SpatialBand, type XrVector3 } from '@acme/ui/xr';
import type { TutorXrLoaderArtProps } from '../tutor-xr-screen.types.ts';
import { RoomButton, type RoomButtonProps } from './RoomButton.native.tsx';
import { RoomPanel } from './RoomPanel.native.tsx';
import { EM_M, LINE_M, RoomText, Shape, Sheet } from './RoomType.native.tsx';
import { useXrRoom } from './xr-room.store.ts';

const PAD = 0.05;
/** Between the last line and the keys. */
const FOOT_GAP = 0.035;
const GAP = 0.014;
const SKILL = 34;
const BODY = 45;
const LEADS = [132, 112, 96, 84, 72, 60];
const SMALL = { pad: 0.04, body: 38, leads: [64, 54, 46] };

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
  const key = minHitSize(ROOM.calm.lesson.distanceM, false, band);
  return (
    <RoomPanel id="lesson" eye={eye} yawDeg={yawDeg} minWidth={0.55}>
      {({ width, height }) => {
        const small = expanded;
        const pad = small ? SMALL.pad : PAD;
        const bodySize = small ? SMALL.body : BODY;
        const inner = width - pad * 2;
        const top = height / 2 - pad;
        const skillH = small || !skill ? 0 : SKILL * LINE_M + 0.022;
        const set = (foot: boolean) => lessonSheet(question || 'Ask Natalie about your work.', {
          width: inner, height: height - pad * 2 - skillH - (foot ? key + FOOT_GAP : 0), em: EM_M, line: LINE_M,
          leadSizes: small ? SMALL.leads : LEADS, bodySize,
        }, page);
        const plain = set(!small);
        const sheet = small && plain.pages > 1 ? set(true) : plain;
        const next = (sheet.page + 1) % sheet.pages;
        const keys: Key[] = [
          ...(small ? [] : [{ label: 'Hint', tone: 'soft', icon: 'lightbulb', beside: true, disabled: !enabled, onPress: onHint } satisfies Key]),
          ...(sheet.pages > 1 ? [{ label: next === 0 ? 'Back to the start' : 'Read on', tone: 'soft', onPress: () => useXrRoom.setState({ lessonPage: next }) } satisfies Key] : []),
          ...(small ? [] : [{ label: 'Check my board', tone: 'print', disabled: !enabled || !hasMarks, onPress: onSubmit } satisfies Key]),
        ];
        const footY = -height / 2 + pad + key / 2;
        /* The key that sends the work is twice the width of the one that asks for help. */
        const spans = keys.map((item) => (item.tone === 'print' ? 1.7 : 1));
        const unit = (inner - GAP * (keys.length - 1)) / spans.reduce((a, b) => a + b, 0);
        const leadH = sheet.leadSize * LINE_M;
        const bodyTop = top - skillH - sheet.lead.length * leadH - (sheet.lead.length ? bodySize * LINE_M * LEAD_GAP : 0);
        let left = -inner / 2;
        return (
          <>
            <Sheet paper width={width} height={height} />
            {skillH ? <RoomText text={skill} y={top - (SKILL * LINE_M) / 2} width={inner} size={SKILL} weight="500" color={ROOM_INK.printQuiet} /> : null}
            {sheet.lead.map((line, i) => (
              <RoomText key={`lead${i}`} text={line} y={top - skillH - leadH * (i + 0.5)} width={inner} size={sheet.leadSize} weight="900" color={ROOM_INK.print} />
            ))}
            {sheet.body.map((line, i) => (
              <RoomText key={`body${i}`} text={line} y={bodyTop - bodySize * LINE_M * (i + 0.5)} width={inner} size={bodySize}
                color={sheet.lead.length ? ROOM_INK.printQuiet : ROOM_INK.print} />
            ))}
            {busy && !small ? <Thinking width={inner} height={key} y={footY} Art={Art} /> : keys.map((item, i) => {
              const w = unit * spans[i]!;
              const x = left + w / 2;
              left += w + GAP;
              return <RoomButton key={item.label} fontSize={40} {...item} width={w} height={key} x={x} y={footY} />;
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
      <Shape points={ViroUI.roundedRect(width, height, 0.032)} material={materials.card} position={[0, 0, 0.001]} />
      {Art ? <ViroNode position={[-width / 2 + height * 0.62, 0, 0.003]}><Art part="rings" height={height * 0.86} /></ViroNode> : null}
      <RoomText text="Natalie is thinking" x={height * 0.55} width={width - height * 1.3} size={40} weight="700" />
    </ViroNode>
  );
}
