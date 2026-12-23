// The question, set like the top of a worksheet.
//
// What is being asked is the biggest thing on the sheet and how to go about it
// is quieter, so a child can find the question from across the room. A question
// that does not split, or does not fit that way, is set evenly and paged.
//
// Sizes are the kit's points; `em` and `line` are metres per point.
// SOT: packages/ui/xr/room-chat.ts
// SOT-KEYWORDS: xr lesson question lead body type size pages worksheet

import { wrapLines } from './room-chat.ts';

export interface LessonBox {
  width: number;
  height: number;
  em: number;
  line: number;
  /** The lead's sizes, largest first, and the size everything else is set at. */
  leadSizes: readonly number[];
  bodySize: number;
}

export interface LessonSheet {
  leadSize: number;
  lead: string[];
  body: string[];
  page: number;
  pages: number;
}

/** Heavy type runs wider than the regular the estimate is made for. */
const HEAVY = 1.04;
const LEAD_LINES = 3;
/* A sum is read whole, so no line breaks beside its signs. */
const SUM = /(?<=[\d)])\s+(?=[-+−×÷*=<>])|(?<=[-+−×÷*=<>])\s+(?=[\d(?_])/g;
const TIE = '\ue000';
/** Between the lead and what follows it, as a share of a body line. */
export const LEAD_GAP = 0.4;

export function lessonSheet(question: string, box: LessonBox, page: number): LessonSheet {
  const text = question.trim();
  const wrap = (part: string, size: number, heavy = false) =>
    wrapLines(part.replace(SUM, TIE), box.width / (size * box.em * (heavy ? HEAVY : 1))).map((line) => line.replaceAll(TIE, ' '));
  /* The first sentence that asks something, or else the first sentence. */
  const asked = /^[^.!?\n]*(?:\.\d[^.!?\n]*)*[.!?]?(?=\s|$)/.exec(text)?.[0] ?? text;
  const rest = text.slice(asked.length).trim();
  const bodyLine = box.bodySize * box.line;
  for (const size of box.leadSizes) {
    const lead = wrap(asked, size, true);
    const body = wrap(rest, box.bodySize);
    const height = lead.length * size * box.line + (body.length ? (body.length + LEAD_GAP) * bodyLine : 0);
    if (lead.length <= LEAD_LINES && height <= box.height + 1e-9) return { leadSize: size, lead, body, page: 0, pages: 1 };
  }
  const lines = wrap(text, box.bodySize);
  const perPage = Math.max(1, Math.floor(box.height / bodyLine + 1e-9));
  const pages = Math.max(1, Math.ceil(lines.length / perPage));
  const at = Math.min(Math.max(0, page), pages - 1);
  return { leadSize: box.bodySize, lead: [], body: lines.slice(at * perPage, (at + 1) * perPage), page: at, pages };
}
