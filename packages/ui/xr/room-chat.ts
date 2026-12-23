// The conversation, broken into lines the headset can draw.
//
// The newest line is always at the bottom and the window rolls up under it, so
// a reply that is still arriving grows in place: no scroll view to remount and
// no position to lose while a child is reading.
//
// The breaks are made here rather than left to the renderer, because a bubble
// has to know its height before it is drawn. Widths are taken a little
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
  /** The first of `lines` that belongs to the turn's newest sentence. */
  newest: number;
}

export interface ChatWindow {
  slices: ChatSlice[];
  /** `back`, held inside the conversation. */
  back: number;
  hasEarlier: boolean;
}

/*
  Advances in ems, measured from Roboto Medium, the headset's system face, and
  rounded up to the next twentieth. That is a few percent wide of the real line,
  which is what covers a system face that is not quite Roboto.
*/
const ADVANCE = new Map<string, number>(([
  [0.2, "'"], [0.25, ' \u00a0,;’‘'], [0.3, '!.:I[]ijl|'], [0.35, '"-`t{}'], [0.4, '()fr“”'], [0.45, '/\\^'], [0.5, '*?_y'],
  [0.55, '<>ceksvxz×'], [0.6, '$+0123456789=EFJLabdghnopqu÷−'], [0.65, '#BKRSTXYZ'], [0.7, '&ACDGPUV~–'], [0.75, '%HNOQ…¼'],
  [0.8, 'w—½'], [0.85, '¾'], [0.9, 'MWm'], [0.95, '@'],
] as const).flatMap(([ems, chars]) => Array.from(chars, (char) => [char, ems] as const)));

function em(char: string): number {
  const known = ADVANCE.get(char);
  if (known !== undefined) return known;
  if (/[\u1100-\u11ff\u2e80-\ud7ff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1.02;
  if ((char.codePointAt(0) ?? 0) > 0xffff) return 1.3;
  /* Accented Latin, and any script the table does not hold. */
  return /\p{Lu}/u.test(char) ? 0.8 : 0.62;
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

/**
 * One sentence to a line, which is how a new reader is given text, and what
 * lets the sentence being said be marked without marking its neighbours.
 */
export const sentences = (text: string): string => text.trim().replace(/([.!?]["”’)]*)\s+(?=\S)/g, '$1\n');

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
  box: { maxEms: number; learnerEms?: number; height: number; lineHeight: number; bubblePad: number; gap: number },
  back: number,
): ChatWindow {
  const wrapped = turns.map((turn) => {
    const hers = turn.who === 'tutor';
    const text = hers ? sentences(turn.text) : turn.text;
    const ems = hers ? box.maxEms : box.learnerEms ?? box.maxEms;
    const lines = wrapLines(text, ems);
    return { turn, lines, newest: lines.length - wrapLines(text.slice(text.lastIndexOf('\n') + 1), ems).length };
  });
  const total = wrapped.reduce((sum, { lines }) => sum + lines.length, 0);
  const held = Math.max(0, Math.min(back, total - 1));
  let skip = held;
  let room = box.height;
  let shown = 0;
  const slices: ChatSlice[] = [];
  for (let i = wrapped.length - 1; i >= 0; i--) {
    const { turn, lines, newest } = wrapped[i]!;
    const end = lines.length - skip;
    if (end <= 0) {
      skip = -end;
      continue;
    }
    skip = 0;
    const fits = Math.floor((room - box.bubblePad * 2 + 1e-9) / box.lineHeight);
    if (fits < 1) break;
    const start = Math.max(0, end - fits);
    const part = lines.slice(start, end);
    shown += part.length;
    slices.unshift({ id: turn.id, who: turn.who, live: turn.live && held === 0, lines: part, newest: Math.max(0, newest - start) });
    room -= part.length * box.lineHeight + box.bubblePad * 2 + box.gap;
    if (part.length < end) break;
  }
  return { slices, back: held, hasEarlier: shown + held < total };
}
