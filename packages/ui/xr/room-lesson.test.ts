// The question fits its sheet, and none of it goes missing.
// SOT: packages/ui/xr/room-lesson.ts
// SOT-KEYWORDS: xr lesson sheet test lead body pages

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEAD_GAP, lessonSheet, type LessonBox } from './room-lesson.ts';

const BOX: LessonBox = { width: 0.88, height: 0.45, em: 0.00115, line: 0.0015, leadSizes: [92, 76, 62], bodySize: 44 };
const flat = (lines: string[]) => lines.join('').replace(/\s/g, '');

test('the question leads and the how follows', () => {
  const sheet = lessonSheet('What is 3/4 + 1/2? Show how you know.', BOX, 0);
  assert.equal(sheet.lead.join(' '), 'What is 3/4 + 1/2?');
  assert.equal(sheet.body.join(' '), 'Show how you know.');
  assert.equal(sheet.leadSize, 92);
});

test('a sum stays on one line', () => {
  assert.deepEqual(lessonSheet('What is 3/4 + 1/2?', BOX, 0).lead, ['What is', '3/4 + 1/2?']);
});

test('a decimal does not end the question', () => {
  assert.equal(lessonSheet('Is 3.5 more than 3? Say why.', BOX, 0).lead.join(' '), 'Is 3.5 more than 3?');
});

test('whatever leads fits the box', () => {
  for (const question of ['Add.', 'What is 3/4 + 1/2? Show how you know, using a drawing or a number line.', 'How many tens are in one thousand two hundred?']) {
    const { lead, leadSize, body } = lessonSheet(question, BOX, 0);
    assert.ok(lead.length > 0, question);
    assert.ok(lead.length * leadSize * BOX.line + (body.length ? (body.length + LEAD_GAP) * BOX.bodySize * BOX.line : 0) <= BOX.height + 1e-9);
  }
});

test('a long problem is paged whole', () => {
  const question = Array.from({ length: 90 }, (_, i) => `word${i}`).join(' ');
  const { pages } = lessonSheet(question, BOX, 0);
  assert.ok(pages > 1);
  const all = Array.from({ length: pages }, (_, page) => lessonSheet(question, BOX, page).body).flat();
  assert.equal(flat(all), question.replace(/\s/g, ''));
  assert.equal(lessonSheet(question, BOX, 99).page, pages - 1);
});
