'use client';
// The on-device tutor — an ExecuTorch chat session running Qwen3-0.6B quantized,
// the smallest model in the registry that can still follow a marking rubric.
//
// WHY LOCAL FIRST. A wrong answer used to land on "your tutor will look at
// this with you" for every `coach-review` question and on a dead error screen
// whenever the headset could not reach `/api/tutor/evaluate`. The child is in
// a headset, often offline-adjacent; the first grader that answers should be
// the one already on the device. `null` is the honest "I could not decide" —
// callers escalate to the server or to tutor review, so difficulty, not
// availability, decides who grades.
//
// THE SAME FLOOR AS THE SERVER. Every generated string is screened through
// `coach-safety-patterns` — the doc 07 §3 layer-3 patterns the server's coach
// classifier applies — before it can reach a panel. A model that trips the
// floor is withheld, not retried.
//
// ONE INSTANCE, LAZILY. The registry's `QWEN3_0_6B.DEFAULT` (XNNPACK 8da4w) is
// downloaded once and loaded into one `createLLMChatSession` per process; a
// per-request load would make every hint wait on ~600 MB of cold mmap. A call
// that races the first download simply waits on the same promise — the panel
// shows "thinking" meanwhile.
//
// executorch 1.0 has no stateless `generate(messages)`: a session keeps history
// and its system prompt is fixed when it is created. Grading and hinting use
// different instructions, so the session starts empty, rewinds after every turn
// (`resetOnTurn`) and each ask sends its instructions and question as one user
// turn. One model in memory, no history carried from one child's answer to the
// next. Thinking is off: the rubric wants one word, not a reasoning trace.
//
// SOT: xr-question-evaluator.ts · coach-safety-patterns.ts ·
//      docs/pack/07-security-child-ai-safety-spec.md §3
// SOT-KEYWORDS: xr local tutor on-device llm executorch qwen grade answer hint generate escalation

import type { LLMChatSession } from 'react-native-executorch';
import type { XrLearningQuestion, XrQuestionOutcome } from '@acme/app/components/xr';
import { loadExecutorch } from '../capture/executorch-runtime.native.ts';
import { coachOutputSafe } from './coach-safety-patterns.ts';

export interface XrLocalVerdict {
  readonly outcome: Extract<XrQuestionOutcome, 'correct' | 'incorrect'>;
  readonly body: string;
}

/* Generations that outlive the child's patience are a "could not decide":
   the flow escalates instead of hanging a panel on a busy NPU. */
const GENERATE_TIMEOUT_MS = 30_000;

let llmPromise: Promise<LLMChatSession> | null = null;

function localLlm(): Promise<LLMChatSession> {
  const executorch = loadExecutorch();
  if (!executorch) return Promise.reject(new Error('ExecuTorch unavailable'));
  llmPromise ??= executorch
    .download(executorch.models.llm.QWEN3_0_6B.DEFAULT)
    .then((model) =>
      executorch.createLLMChatSession(model, {
        resetOnTurn: true,
        generationConfig: { enableThinking: false },
      }),
    );
  return llmPromise.catch((error: unknown) => {
    llmPromise = null; // A failed download or load may succeed on the next ask.
    throw error;
  });
}

/* One turn at a time: the session owns a single KV cache. */
let turns: Promise<unknown> = Promise.resolve();

async function generate(
  llm: LLMChatSession,
  messages: { role: 'system' | 'user'; content: string }[],
): Promise<string> {
  const prompt = messages.map((message) => message.content).join('\n\n');
  const result = await llm.sendMessage(prompt);
  const last = result.messages.at(-1);
  return last?.role === 'assistant' && typeof last.content === 'string' ? last.content : '';
}

/** The question reduced to what a text-only marker can see. */
function questionText(question: XrLearningQuestion): string {
  const choices =
    question.choices?.map((c, i) => `  ${i + 1}. ${c.label}`).join('\n') ?? '';
  return [
    `Question: ${question.prompt}`,
    question.supportingText ? `Context: ${question.supportingText}` : '',
    choices ? `Choices:\n${choices}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

async function ask(messages: { role: 'system' | 'user'; content: string }[]): Promise<string | null> {
  try {
    const llm = await localLlm();
    const turn = turns.then(() => generate(llm, messages));
    turns = turn.catch(() => {});
    const reply = await Promise.race([
      turn,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), GENERATE_TIMEOUT_MS)),
    ]);
    if (reply === null) {
      llm.stop(); // Free the cache for the next ask; the late reply is discarded.
      return null;
    }
    /* The safety floor is the last thing text crosses, not the first — a
       prompt-shaped model can still produce a screened pattern. */
    return coachOutputSafe(reply) ? reply : null;
  } catch {
    return null;
  }
}

/**
 * Mark one answer against the question. Returns `null` whenever the model is
 * unavailable, unsure, times out, or trips the safety floor — `null` is the
 * escalation signal, never a wrong verdict.
 */
export async function xrLocalGrade(
  question: XrLearningQuestion,
  answerText: string,
): Promise<XrLocalVerdict | null> {
  const reply = await ask([
    {
      role: 'system',
      content:
        'You are a teacher marking a child\'s schoolwork. Reply with exactly one word — ' +
        'CORRECT, INCORRECT, or UNSURE — then a dash and one short, kind sentence for the child. ' +
        'Use UNSURE when the question cannot be marked from text alone (drawings, multi-step working, ' +
        'ambiguous wording). Never explain your reasoning.',
    },
    { role: 'user', content: `${questionText(question)}\n\nThe child's answer: ${answerText}` },
  ]);
  if (!reply) return null;
  const match = /^\s*(CORRECT|INCORRECT)\b[\s\-–—:]*(.*)$/is.exec(reply);
  if (!match) return null;
  const body = (match[2] ?? '').replace(/\s+/g, ' ').trim();
  return {
    outcome: match[1]!.toUpperCase() === 'CORRECT' ? 'correct' : 'incorrect',
    body: body || (match[1]!.toUpperCase() === 'CORRECT' ? 'That is right — well done.' : 'Not quite — have another look.'),
  };
}

/**
 * One hint, never the answer. `null` means the panel shows its authored
 * fallback or an honest "no hint" — a generated wrong-direction hint is worse
 * than none.
 */
export async function xrLocalHint(question: XrLearningQuestion): Promise<string | null> {
  const reply = await ask([
    {
      role: 'system',
      content:
        'You are a patient tutor. Give ONE short hint that helps a child start this problem — ' +
        'one or two sentences, never the answer, never the final number.',
    },
    { role: 'user', content: questionText(question) },
  ]);
  return reply?.trim() || null;
}
