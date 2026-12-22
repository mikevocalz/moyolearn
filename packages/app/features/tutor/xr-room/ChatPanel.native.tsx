'use client';
// Talking with Natalie, in words: her reply grows here as it arrives.
//
// The newest line sits at the bottom and older ones roll up, so a streaming
// reply never moves the place a child is reading from. Stop is offered while
// she speaks and replaces the reply keys, because a child who wants quiet
// should not have to look for it.
//
// Comfort: text changes in place, nothing slides. Reads no sensors.
// SOT: packages/ui/xr/room-chat.ts · ../tutor.store.ts
// SOT-KEYWORDS: xr chat panel natalie streaming captions bubble stop say again show me

import { useEffect } from 'react';
import { ViroNode, ViroPolygon, ViroUI, ViroUIText } from '@reactvision/react-viro';
import { chatTurns, chatWindow, keyRow, minHitSize, ROOM, type ChatTurn, type SpatialBand, type XrVector3 } from '@acme/ui/xr';
import { useTutorStore } from '../tutor.store.ts';
import { useXrSession } from '../xr-session.store.ts';
import { EM_M, LINE_M, RoomButton, type RoomButtonProps } from './RoomButton.native.tsx';
import { RoomPanel } from './RoomPanel.native.tsx';
import { useXrRoom } from './xr-room.store.ts';

const FONT = 48;
const LINE = FONT * LINE_M;
const PAD = 0.03;
const GAP = 0.02;
const BUBBLE_PAD = 0.02;
const BUBBLE_GAP = 0.022;
/** How far each side's bubbles are held in from the other's edge. */
const INDENT = 0.05;
const PAGE_LINES = 4;
/** Room for the longest word on a chat key at a readable size. */
const KEY_WORD_M = 0.18;

type Key = Pick<RoomButtonProps, 'label' | 'tone' | 'disabled' | 'onPress'>;
type StageKind = ReturnType<typeof useTutorStore.getState>['state']['kind'];

/** What the stage says when it is not a turn in the conversation. */
const NOTICE: Partial<Record<StageKind, string>> = {
  thinking: 'Thinking…',
  retry: 'I couldn’t reach Natalie just then. Your work is saved.',
  paused: 'Natalie is taking a break. Nothing you did. Your work is saved.',
  'signed-out': 'You’re signed out. Go back to your lesson to sign in. Your work is saved.',
  ended: 'All done for now. Your work is saved.',
  crisis: 'Please tell a trusted adult.',
};

export function ChatPanel({ eye, yawDeg, band, status, canSend }: {
  eye: XrVector3;
  yawDeg: number;
  band: SpatialBand;
  status: string;
  canSend: boolean;
}) {
  const messages = useTutorStore((s) => s.messages);
  const state = useTutorStore((s) => s.state);
  const reply = useTutorStore((s) => s.reply);
  const hushed = useTutorStore((s) => s.hushed);
  const back = useXrRoom((s) => s.chatBack);
  const { materials, colors } = ViroUI.useTheme();
  const layer = ViroUI.useLayer();

  const speaking = state.kind === 'speaking' && !state.utterance.restored;
  const said = state.kind === 'speaking' ? state.utterance.text : reply;
  const turns: ChatTurn[] = chatTurns(messages, said ? { text: said, live: speaking } : null);
  const notice = NOTICE[state.kind];
  if (notice) turns.push({ id: 'notice', who: 'tutor', text: notice, live: false });
  if (turns.length === 0) turns.push({ id: 'hello', who: 'tutor', text: 'I’m here. Press Ask Natalie and tell me what you’re thinking.', live: false });

  /* A new turn is worth coming back to the bottom for; a longer one is not. */
  const count = turns.length;
  useEffect(() => { useXrRoom.setState({ chatBack: 0 }); }, [count]);

  const say = (text: string) => useXrSession.getState().queueSay(text);
  const verbs: Key[] = speaking && !hushed
    ? [{ label: 'Stop', tone: 'danger', onPress: () => useTutorStore.getState().hush() }]
    : state.kind === 'retry'
      ? [{ label: 'Try again', tone: 'primary', onPress: () => { void useTutorStore.getState().coach(''); } }]
      : said && !notice
        ? [
          { label: 'Show me', disabled: !canSend, onPress: () => say('Can you show me with an example like mine? Please don’t give away my answer.') },
          { label: 'Say again', disabled: !canSend, onPress: () => {
            if (!useTutorStore.getState().sayAgain()) say('Can you say that again, please?');
          } },
        ]
        : [];

  return (
    <RoomPanel id="chat" eye={eye} yawDeg={yawDeg} title="Natalie" subtitle={status} minWidth={0.5}>
      {({ width, height }) => {
        const inner = width - PAD * 2;
        const bubbleW = inner - INDENT;
        const floor = minHitSize(ROOM.calm.chat.distanceM, false, band);
        const minKey = Math.max(floor, KEY_WORD_M);
        const perRow = keyRow(inner, minKey, 3).count;
        const logFor = (keys: number) => {
          const rows = Math.ceil(keys / perRow);
          return height - PAD * 2 - rows * (floor + GAP);
        };
        const measure = (keys: number) => chatWindow(turns, {
          maxEms: (bubbleW - BUBBLE_PAD * 2) / (FONT * EM_M),
          height: logFor(keys), lineHeight: LINE, bubblePad: BUBBLE_PAD, gap: BUBBLE_GAP,
        }, back);
        let view = measure(verbs.length);
        const paging: Key[] = view.hasEarlier || view.back > 0
          ? [
            ...(view.hasEarlier ? [{ label: 'Earlier', onPress: () => useXrRoom.setState({ chatBack: view.back + PAGE_LINES }) }] : []),
            ...(view.back > 0 ? [{ label: 'Newest', onPress: () => useXrRoom.setState({ chatBack: 0 }) }] : []),
          ]
          : [];
        /* A small panel keeps the words and the verb, not the paging. */
        const keys = logFor(paging.length + verbs.length) >= LINE * 3 ? [...paging, ...verbs] : verbs;
        if (keys.length !== verbs.length) view = measure(keys.length);

        let y = height / 2 - PAD - logFor(keys.length);
        const bubbles = view.slices.slice().reverse().map((slice) => {
          const h = slice.lines.length * LINE + BUBBLE_PAD * 2;
          const at = y + h / 2;
          y += h + BUBBLE_GAP;
          const mine = slice.who === 'learner';
          return (
            <ViroNode key={slice.id} position={[(mine ? 1 : -1) * (INDENT / 2), at, 0.001]}>
              <ViroPolygon vertices={ViroUI.roundedRect(bubbleW, h, 0.03)} holes={[]} materials={[mine ? materials.button : materials.panel]}
                renderingOrder={layer.highlight} shadowCastingBitMask={0} />
              {slice.live ? (
                <ViroPolygon vertices={ViroUI.roundedRect(0.008, h - 0.04, 0.0036)} holes={[]} position={[-bubbleW / 2 + 0.01, 0, 0.001]}
                  materials={[materials.fill]} renderingOrder={layer.text} shadowCastingBitMask={0} />
              ) : null}
              {slice.lines.map((line, i) => (
                <ViroNode key={i} position={[0.004, h / 2 - BUBBLE_PAD - LINE * (i + 0.5), 0]}>
                  <ViroUIText text={line} width={bubbleW - BUBBLE_PAD * 2} fontSize={FONT} lines={1} color={colors.text} />
                </ViroNode>
              ))}
            </ViroNode>
          );
        });
        return (
          <>
            {bubbles}
            {keys.map((key, i) => {
              const row = Math.floor(i / perRow);
              const inRow = Math.min(perRow, keys.length - row * perRow);
              const layout = keyRow(inner, minKey, inRow);
              const rows = Math.ceil(keys.length / perRow);
              return (
                <RoomButton key={key.label} {...key} width={layout.keyWidth} height={floor} x={layout.x(i - row * perRow)}
                  y={-height / 2 + PAD + floor / 2 + (rows - 1 - row) * (floor + GAP)} />
              );
            })}
          </>
        );
      }}
    </RoomPanel>
  );
}
