// The caption window: the newest words stay in view while they arrive, and
// nothing a child scrolls back to is dropped or repeated.
// SOT: packages/ui/xr/room-chat.ts
// SOT-KEYWORDS: xr chat window test stream wrap back earlier

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatTurns, chatWindow, sentences, textEms, wrapLines, type ChatTurn } from './room-chat.ts';

const turn = (id: string, text: string, who: ChatTurn['who'] = 'tutor', live = false): ChatTurn => ({ id, text, who, live });
const BOX = { maxEms: 6, height: 1, lineHeight: 0.1, bubblePad: 0.02, gap: 0.03 };

test('lines fit and no word is lost', () => {
  const text = 'What happens when you split three quarters into halves? Antidisestablishmentarianism 3/4 + 1/2';
  const lines = wrapLines(text, 8);
  for (const line of lines) assert.ok(textEms(line) <= 8 + 1e-9, line);
  assert.equal(lines.join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
});

test('blank text has no lines', () => assert.deepEqual(wrapLines(' \n ', 5), []));

test('the lesson question stays off the thread, and a silent board says so', () => {
  const turns = chatTurns(
    [{ id: 'problem-1', role: 'tutor', text: '3/4 + 1/2' }, { id: 'a', role: 'learner', text: '' }],
    { text: 'Nice drawing.', live: true },
  );
  assert.deepEqual(turns.map((t) => [t.id, t.who, t.text, t.live]), [
    ['a', 'learner', 'I sent my board.', false],
    ['reply', 'tutor', 'Nice drawing.', true],
  ]);
});

test('a reply longer than the window shows its newest lines', () => {
  const text = Array.from({ length: 40 }, (_, i) => `w${i}`).join('\n');
  const view = chatWindow([turn('q', 'hello', 'learner'), turn('r', text, 'tutor', true)], BOX, 0);
  assert.equal(view.slices.length, 1);
  assert.equal(view.slices[0]!.lines.at(-1), 'w39');
  assert.equal(view.slices[0]!.live, true);
  assert.equal(view.hasEarlier, true);
});

test('paging back reaches the first line and stops there', () => {
  const turns = Array.from({ length: 8 }, (_, i) => turn(`t${i}`, `one${i}\ntwo${i}`));
  const seen = new Set<string>();
  for (let back = 0; back < 20; back++) {
    const view = chatWindow(turns, BOX, back);
    view.slices.forEach((slice) => slice.lines.forEach((line) => seen.add(line)));
    const used = view.slices.reduce((sum, s) => sum + s.lines.length * 0.1 + 0.04, 0) + 0.03 * (view.slices.length - 1);
    assert.ok(used <= 1 + 1e-9);
  }
  assert.equal(seen.size, 16);
  assert.equal(chatWindow(turns, BOX, 999).back, 15);
  assert.equal(chatWindow(turns, BOX, 999).hasEarlier, false);
});

test('an empty thread draws nothing', () => {
  assert.deepEqual(chatWindow([], BOX, 3), { slices: [], back: 0, hasEarlier: false });
});

test('her newest sentence is known, wherever the window cuts it', () => {
  assert.equal(sentences('Nice work! It is 3.5 now. “Why?” Tell me'), 'Nice work!\nIt is 3.5 now.\n“Why?”\nTell me');
  const text = 'One two. Three four five six';
  const whole = chatWindow([turn('r', text, 'tutor', true)], BOX, 0).slices[0]!;
  assert.deepEqual(whole.lines.slice(whole.newest).join(' '), 'Three four five six');
  const cut = chatWindow([turn('r', text, 'tutor', true)], { ...BOX, height: 0.15 }, 0).slices[0]!;
  assert.deepEqual([cut.lines.length, cut.newest], [1, 0]);
});

test('what a child said keeps its own lines', () => {
  const [slice] = chatWindow([turn('a', 'Hi. Ok', 'learner')], BOX, 0).slices;
  assert.deepEqual(slice!.lines, ['Hi. Ok']);
});
