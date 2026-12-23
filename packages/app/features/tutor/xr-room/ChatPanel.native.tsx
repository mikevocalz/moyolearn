'use client';
// Talking with Natalie, in words: her reply grows here as it arrives.
//
// Set as reading rather than as a messaging app. Her words are the page, a
// sentence to a line; what the child said sits to the right in a quiet box; and
// the sentence she is on is in the room's yellow, so a child who looks over from
// her face finds the place at once.
//
// The thread starts at the top and a reply adds lines below, so nothing already
// on the panel moves while it streams; once the panel is full the oldest lines
// roll off. Stop is offered while
// she speaks and replaces the reply keys, because a child who wants quiet
// should not have to look for it.
//
// Comfort: text changes in place, nothing slides. Reads no sensors.
// SOT: packages/ui/xr/room-chat.ts · ../tutor.store.ts
// SOT-KEYWORDS: xr chat panel natalie streaming captions highlight stop say again show me

import { useEffect } from 'react';
import { ViroNode, ViroUI } from '@reactvision/react-viro';
import { chatTurns, chatWindow, keyRow, PANEL, panelFrame, ROOM, ROOM_INK, ROOM_PALETTE, textEms, type ChatSlice, type ChatTurn, type SpatialBand, type XrVector3 } from '@acme/ui/xr';
import { useTutorStore } from '../tutor.store.ts';
import { useXrSession } from '../xr-session.store.ts';
import { RoomButton, type RoomButtonProps } from './RoomButton.native.tsx';
import { RoomPanel } from './RoomPanel.native.tsx';
import { EM_M, LINE_M, PanelTitle, RoomText, Shape, Sheet } from './RoomType.native.tsx';
import { useXrRoom } from './xr-room.store.ts';

const FONT = 45;
const LINE = FONT * LINE_M;
const GAP = 0.012;
const BUBBLE_PAD = 0.014;
const BUBBLE_GAP = 0.024;
/** How far a child's own words are held in from the left. */
const INDENT = 0.07;
const PAGE_LINES = 4;
/** Room for the longest word on a chat key at a readable size. */
const KEY_WORD_M = 0.18;

type Key = Pick<RoomButtonProps, 'label' | 'tone' | 'icon' | 'beside' | 'disabled' | 'onPress'>;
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

/** One turn, or the part of it in view. `inner` is the column it is set in. */
function Turn({ slice, inner, latest }: { slice: ChatSlice; inner: number; latest: boolean }) {
  const h = slice.lines.length * LINE + BUBBLE_PAD * 2;
  const { materials } = ViroUI.useTheme();
  const lineY = (i: number) => h / 2 - BUBBLE_PAD - LINE * (i + 0.5);
  if (slice.who === 'learner') {
    const words = Math.max(...slice.lines.map(textEms)) * FONT * EM_M;
    const box = Math.min(inner - INDENT, words + 0.044);
    return (
      <ViroNode position={[inner / 2 - box / 2, 0, 0]}>
        <Shape points={ViroUI.roundedRect(box, h, PANEL.innerRadius)} material={materials.control} position={[0, 0, 0.001]} />
        {slice.lines.map((line, i) => (
          <RoomText key={i} text={line} x={0.004} y={lineY(i)} width={box - 0.036} size={FONT} color={ROOM_PALETTE.text} />
        ))}
      </ViroNode>
    );
  }
  return (
    <>
      {slice.lines.map((line, i) => {
        const now = slice.live && i >= slice.newest;
        return (
          <RoomText key={i} text={line} y={lineY(i)} width={inner} size={FONT} weight={now ? '500' : '400'}
            color={now ? ROOM_INK.live : latest ? ROOM_PALETTE.text : ROOM_PALETTE.secondaryText} />
        );
      })}
    </>
  );
}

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
  const expanded = useXrRoom((s) => s.expanded);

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
    ? [{ label: 'Stop', tone: 'lead', icon: 'square', beside: true, onPress: () => useTutorStore.getState().hush() }]
    : state.kind === 'retry'
      ? [{ label: 'Try again', tone: 'lead', onPress: () => { void useTutorStore.getState().coach(''); } }]
      : said && !notice
        ? [
          { label: 'Show me', disabled: !canSend, onPress: () => say('Can you show me with an example like mine? Please don’t give away my answer.') },
          { label: 'Say again', disabled: !canSend, onPress: () => {
            if (!useTutorStore.getState().sayAgain()) say('Can you say that again, please?');
          } },
        ]
        : [];

  return (
    <RoomPanel id="chat" eye={eye} yawDeg={yawDeg} minWidth={0.5}>
      {({ width, height }) => {
        const { distanceM } = ROOM[expanded ? 'expanded' : 'calm'].chat;
        const { key: floor, inner: row, keysY } = panelFrame(width, height, distanceM, band);
        const inner = row - PANEL.textInset * 2;
        const minKey = Math.max(floor, KEY_WORD_M);
        const perRow = keyRow(row, minKey, 3).count;
        const rowsOf = (keys: number) => Math.ceil(keys / perRow);
        const bodyFor = (keys: number) => panelFrame(width, height, distanceM, band, rowsOf(keys)).body;
        const logFor = (keys: number) => bodyFor(keys).height - PANEL.textTop;
        const measure = (keys: number) => chatWindow(turns, {
          maxEms: inner / (FONT * EM_M), learnerEms: (inner - INDENT - 0.044) / (FONT * EM_M),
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
        const keys: Key[] = logFor(paging.length + verbs.length) >= LINE * 3 ? [...paging, ...verbs] : verbs;
        if (keys.length !== verbs.length) view = measure(keys.length);

        let y = bodyFor(keys.length).top - PANEL.textTop;
        const words = view.slices.map((slice, i) => {
          const h = slice.lines.length * LINE + BUBBLE_PAD * 2;
          const at = y - h / 2;
          y -= h + BUBBLE_GAP;
          return (
            <ViroNode key={slice.id} position={[0, at, 0.001]}>
              <Turn slice={slice} inner={inner} latest={i === view.slices.length - 1 && view.back === 0} />
            </ViroNode>
          );
        });
        return (
          <>
            <Sheet width={width} height={height} />
            <PanelTitle frame={panelFrame(width, height, distanceM, band)} title="Natalie" status={status || (speaking && !hushed ? 'Speaking' : '')} />
            {words}
            {keys.map((key, i) => {
              const line = Math.floor(i / perRow);
              const layout = keyRow(row, minKey, Math.min(perRow, keys.length - line * perRow), GAP);
              return (
                <RoomButton key={key.label} {...key} width={layout.keyWidth} height={floor} x={layout.x(i - line * perRow)}
                  y={keysY + (rowsOf(keys.length) - 1 - line) * (floor + GAP)} />
              );
            })}
          </>
        );
      }}
    </RoomPanel>
  );
}
