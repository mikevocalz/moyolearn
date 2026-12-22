// The conversation, broken into lines the headset can draw.
//
// The newest line is always at the bottom and the window rolls up under it, so
// a reply that is still arriving grows in place: no scroll view to remount and
// no position to lose while a child is reading.
//
// The breaks are made here rather than left to the renderer, because a bubble
// has to know its height before it is drawn. Widths are estimated a little
// wide, so a line can come out short but never wraps a second time.
// SOT: packages/app/features/tutor/tutor.store.ts
// SOT-KEYWORDS: xr chat stream bubble wrap lines window caption natalie turns

export interface ChatTurn {
  id: string;
  who: 'tutor' | 'learner';
  text: string;
  /** Still arriving. */
  live: boolean;
}

export interface ChatSlice {
  id: string;
  who: ChatTurn['who'];
  live: boolean;
  lines: string[];
}

export interface ChatWindow {
  slices: ChatSlice[];
  /** `back`, held inside the conversation. */
  back: number;
  hasEarlier: boolean;
}

/* A generous advance per character class, in ems of the kit's sans-serif. */
function em(char: string): number {
  if (/[\u1100-\u11ff\u2e80-\ud7ff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1.02;
  if (/[iljtfrI.,'’!|:;()[\] ]/.test(char)) return 0.36;
  if (/[mwMW@%—]/.test(char)) return 0.92;
  if (/[A-Z0-9+=<>~&?×÷−]/.test(char)) return 0.7;
  if ((char.codePointAt(0) ?? 0) > 0xffff) return 1.3;
  return 0.58;
}

export const textEms = (text: string): number => Array.from(text).reduce((sum, char) => sum + em(char), 0);

/** Break text at spaces to `maxEms`, splitting only a word too long to fit. */
export function wrapLines(text: string, maxEms: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    let width = 0;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const lead = line ? em(' ') : 0;
      const need = textEms(word);
      if (line && width + lead + need > maxEms) {
        lines.push(line);
        line = '';
        width = 0;
      }
      if (need > maxEms) {
        for (const char of Array.from(word)) {
          if (line && width + em(char) > maxEms) {
            lines.push(line);
            line = '';
            width = 0;
          }
          line += char;
          width += em(char);
        }
        continue;
      }
      line += (line ? ' ' : '') + word;
      width += (line === word ? 0 : em(' ')) + need;
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** The thread as it reads: the lesson's own question is on the lesson panel. */
export function chatTurns(
  messages: readonly { id: string; role: string; text: string }[],
  reply: { text: string; live: boolean } | null,
): ChatTurn[] {
  const turns: ChatTurn[] = messages
    .filter((message) => !message.id.startsWith('problem-'))
    .map((message) => ({
      id: message.id,
      who: message.role === 'tutor' ? 'tutor' : 'learner',
      text: message.text.trim() || (message.role === 'tutor' ? '' : 'I sent my board.'),
      live: false,
    } satisfies ChatTurn))
    .filter((turn) => turn.text.length > 0);
  if (reply && reply.text.trim()) turns.push({ id: 'reply', who: 'tutor', text: reply.text.trim(), live: reply.live });
  return turns;
}

/**
 * The part of the thread that fits in `height`, ending `back` lines before the
 * newest one. Measured in the same units as `lineHeight` and `bubblePad`.
 */
export function chatWindow(
  turns: readonly ChatTurn[],
  box: { maxEms: number; height: number; lineHeight: number; bubblePad: number; gap: number },
  back: number,
): ChatWindow {
  const wrapped = turns.map((turn) => ({ turn, lines: wrapLines(turn.text, box.maxEms) }));
  const total = wrapped.reduce((sum, { lines }) => sum + lines.length, 0);
  const held = Math.max(0, Math.min(back, total - 1));
  let skip = held;
  let room = box.height;
  let shown = 0;
  const slices: ChatSlice[] = [];
  for (let i = wrapped.length - 1; i >= 0; i--) {
    const { turn, lines } = wrapped[i]!;
    const end = lines.length - skip;
    if (end <= 0) {
      skip = -end;
      continue;
    }
    skip = 0;
    const fits = Math.floor((room - box.bubblePad * 2 + 1e-9) / box.lineHeight);
    if (fits < 1) break;
    const part = lines.slice(Math.max(0, end - fits), end);
    shown += part.length;
    slices.unshift({ id: turn.id, who: turn.who, live: turn.live && held === 0, lines: part });
    room -= part.length * box.lineHeight + box.bubblePad * 2 + box.gap;
    if (part.length < end) break;
  }
  return { slices, back: held, hasEarlier: shown + held < total };
}
