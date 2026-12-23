'use client';
import { create } from 'zustand';
import {
  countImages,
  MAX_TUTOR_IMAGES,
  type TutorAttachment,
  type TutorMessage,
  TutorStageState,
  type TutorPresencePreference,
} from '@acme/ui';
import { streamFetch } from './stream-fetch';
import { fetchSession, postMessage } from './session.client.ts';
import { resumedProblem } from './resume-problem.ts';
import { traceAttempt, DEFAULT_TRACING, inferSkillTitle } from '@acme/student-model/pure';
import {
  API_URL,
  COACH_RESPONSE_TIMEOUT_MS,
  COACH_STALL_TIMEOUT_MS,
} from './tutor-constants.ts';
import { audioQueue, type TutorVoiceRef } from './tutor-audio.ts';
import { boardSessionKey, disposeBoardSession, DRAFT_BOARD_KEY } from './board-session.ts';
import { isToneKey, type ToneKey } from './tutor-tone';
import type { CoachEvent } from './coach.service';
import type { TurnImage } from '@acme/inference';

interface TutorState {
  sessionGeneration: number;
  endForPriorWork: () => void;
  state: TutorStageState;
  problem: string;
  /**
   * Staged for the next turn, not yet sent.
   *
   * Lives on the store rather than in the composer because a turn is
   * message-plus-attachments: the send path has to read both, and a photo held
   * in component state would be lost the moment the stage re-rendered around a
   * streaming reply.
   */
  /**
   * The conversation so far.
   *
   * Kept because the stage used to render only the CURRENT turn, so a photo a
   * child sent vanished the moment Natalie replied. A tutoring session is a
   * history: re-reading the hint from two turns back is the normal case.
   */
  messages: readonly TutorMessage[];
  /**
   * Natalie's newest turn, until the child's next one files it in `messages`.
   *
   * `state.utterance` holds it only while she is SPEAKING, so a reply she had
   * finished saying was in neither place: gone from the headset's captions, and
   * gone from the thread for good once the child answered.
   */
  reply: string;
  /** The child pressed Stop: this turn's words still arrive, its voice does not. */
  hushed: boolean;
  /**
   * The server's id for this conversation, once resolved.
   *
   * Null means nothing has been persisted yet, and every write below is a
   * no-op rather than a crash: losing the sync is a smaller failure than
   * refusing to let a child carry on working offline.
   */
  sessionId: string | null;
  /**
   * Resolves the learner's open session and replaces the thread with it.
   *
   * The conversation belongs to the LEARNER, not to the tab, so both devices
   * ask the same question and get the same answer. Identity never travels —
   * the server reads it from `ctx`.
   */
  hydrate: (problem: string, onWorksheetCursor?: boolean) => Promise<void>;
  /**
   * Appends a learner turn. Pass `id` to adopt the server's, which is what
   * lets a queued upload address its attachment later.
   */
  say: (message: Omit<TutorMessage, 'id'> & { id?: string }) => void;
  attachments: readonly TutorAttachment[];
  addAttachment: (attachment: TutorAttachment) => void;
  removeAttachment: (id: string) => void;
  /**
   * Fills in a voice note's transcript once it has been written out.
   *
   * Updates the STAGED attachment and any already sent, because a note is
   * commonly transcribed after its turn has gone — the thread should catch up
   * rather than keep saying "Writing this out…" forever.
   */
  setAttachmentTranscript: (id: string, transcript: string) => void;
  skillTitle: string;
  mastery: number;
  attempts: number;
  hintDepth: number;
  masteryBySkill: Record<string, number>;
  attemptsBySkill: Record<string, number>;
  /**
   * `problem` is a machine reading of a photograph or a document.
   *
   * Mirrored from the capture store by the same effect that mirrors the text,
   * because `coach` builds the request body and this has to be in it. It
   * OUTLIVES the photograph on purpose: every coaching turn is a fresh call
   * carrying one system half and one message — there is no conversation history
   * in the payload — so a model that saw the page on turn one has forgotten it
   * by turn two and still needs telling that `12 : 4` may not be a colon.
   */
  problemIsReading: boolean;
  /**
   * Drops a terminal failure state left over from an earlier visit.
   *
   * The screen calls it on mount. `retry` and `signed-out` are the two states
   * that describe a REQUEST rather than the conversation, so re-entering the
   * screen must not inherit them — everything else here is a fact about where
   * the lesson is and survives.
   */
  /**
   * True once the tutor surface has actually presented — 3D live, or 2D
   * settled. Written by `tutor-avatar`, read by the screen so a failure is
   * never drawn beside a pane that still says "Natalie's getting ready…".
   */
  presenceLive: boolean;
  setPresenceLive: (live: boolean) => void;
  clearStaleFailure: () => void;
  start: (problem: string | null, isReading?: boolean) => void;
  /** Records the attempt against the student model. Says nothing — `coach` does. */
  respond: (isCorrect: boolean) => void;
  /** The last evaluated answer, for the coach turn's tone. Null until one lands. */
  lastOutcome: 'correct' | 'incorrect' | null;
  /**
   * Streams a coaching turn. Owns everything the learner sees.
   *
   * `image` rides THIS turn and is not kept: the photograph is how the model
   * reads the operators the recogniser could not encode, and re-sending it on
   * every later turn would bill a child's daily budget for a page the model has
   * already read. What persists instead is `problemIsReading`, which is the
   * cheap half.
   */
  coach: (message: string, image?: TurnImage) => Promise<void>;
  /**
   * Quiet, now. The stream keeps running on purpose: it is also how the safety
   * plane withdraws a sentence, and cutting it would leave that sentence up.
   */
  hush: () => void;
  /** Say the newest turn again, exactly. False when there is no voice to replay. */
  sayAgain: () => boolean;
  /** Natalie's display presentation. Does not affect the model, voice, or captions. */
  tutorPresence: TutorPresencePreference;
  /** Override the recommended default (e.g. the learner chose Voice only). */
  setTutorPresence: (presence: TutorPresencePreference) => void;
  /** The current tone from the coaching turn; drives voice and face. */
  currentTone: ToneKey | null;
}

/**
 * The end of a day's work, in the stage's own vocabulary.
 *
 * Effort and what she did, never a streak and never a limit (doc 07's
 * break-nudge). `masteryDelta: 0` because the summary is about the session
 * ending, not about a measurement — the progress surfaces own that number and
 * inventing one here would put a score on a screen whose message is "you're
 * done for today".
 */
/** The newest turn's sentences with their signed tags, for `sayAgain`. */
let voiced: { text: string; voice: TutorVoiceRef }[] = [];
/** The coaching stream now open, or 0. A stopped turn settles when it closes. */
let openTurn = 0;
let turns = 0;

const DONE_FOR_TODAY: TutorStageState = {
  kind: 'ended',
  summary: { title: 'Great work today', masteryDelta: 0 },
};

/**
 * Module-level audio queue for the live tutor voice. It is not React state so
 * it survives re-renders and is owned by the store, not a component.
 * Imported from `tutor-audio` so the avatar can share the same instance.
 */

/**
 * Reads the coach route's SSE frames. Written by hand rather than with
 * `EventSource` because the turn is a POST — `EventSource` is GET-only, and
 * putting a child's problem in a query string puts it in every access log
 * between here and the server.
 */
async function* readCoachEvents(response: Response): AsyncGenerator<CoachEvent> {
  const reader = response.body?.getReader();
  if (!reader) return;

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    // The last element is whatever arrived after the final blank line: either
    // an empty string or a half-received frame. Either way it is not complete.
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const line = frame.trim();
      if (!line.startsWith('data:')) continue;
      yield JSON.parse(line.slice(5).trim()) as CoachEvent;
    }
  }
}

export const useTutorStore = create<TutorState>((set, get) => ({
  state: { kind: 'presence' },
  problem: '',
  problemIsReading: false,
  attachments: [],
  messages: [],
  reply: '',
  hushed: false,
  /*
    `auto`, NOT `compact`, and the difference is everything downstream.

    `tutor-screen` resolves presence from the grade band, the size class and the
    reduced-motion setting — but only when the stored value is `auto`. Seeding
    a concrete `compact` here meant that resolution never ran once: a K–2
    learner, whose band the responsive spec puts at `visible` precisely because
    voice-first children need a face, silently got the 6–12 register, and a
    learner with Reduce Motion on was never demoted to `audio-only`. The whole
    of `recommendedTutorPresenceFor` was unreachable code.

    `auto` means "nobody has chosen yet". The first time the learner presses the
    reveal rail this becomes a concrete value and stays one — an explicit
    preference outranks auto (spec §1, resolution order 1).
  */
  presenceLive: false,
  tutorPresence: 'auto' as TutorPresencePreference,
  currentTone: null,
  sessionId: null,
  sessionGeneration: 0,
  endForPriorWork: () => {
    audioQueue.stop();
    set((s) => ({ sessionGeneration: s.sessionGeneration + 1,
      state: { kind: 'ended', summary: { title: 'All problems were already done', masteryDelta: 0 } } }));
  },
  skillTitle: '',
  mastery: DEFAULT_TRACING.prior,
  lastOutcome: null,
  attempts: 0,
  hintDepth: 0,
  masteryBySkill: {},
  attemptsBySkill: {},
  hydrate: async (problem, onWorksheetCursor = false) => {
    const generation = get().sessionGeneration;
    const snapshot = await fetchSession(problem);
    if (get().sessionGeneration !== generation) return;
    if (snapshot === null) return;

    const { opener: problemText, coaching } = resumedProblem(snapshot.problem, problem, onWorksheetCursor);
    const sessionComplete = snapshot.budget.kind === 'session-complete';

    /*
      Only a TRAILING tutor turn. One with the child's reply after it is finished
      business and belongs in the thread; only the last one is still awaiting an
      answer.
    */
    const last = snapshot.messages[snapshot.messages.length - 1];
    const lastTutorTurn = last?.role === 'tutor' ? last : undefined;
    const history = lastTutorTurn ? snapshot.messages.slice(0, -1) : snapshot.messages;

    voiced = [];
    set((s) => ({
      sessionId: snapshot.sessionId,
      reply: lastTutorTurn?.text ?? '',
      hushed: false,
      problem: coaching.length > 0 ? coaching : s.problem,
      /*
        A RESUMED session is not a thinking one.

        `start` sets `thinking` because a problem landing is immediately
        followed by a coaching turn — true on a fresh session, false on a
        resumed one, where the opening turn is deliberately suppressed. Nothing
        was coming, so the badge sat on "Thinking" forever and the child was
        told the tutor was working on something she had already answered.

        THE LAST TUTOR TURN COMES BACK LIVE, not as history.

        `presence` was wrong here twice over. It draws "we were on question N —
        want to pick up there?", and nothing has ever passed a question number,
        so a returning child read "we were on question ..." — a placeholder
        standing exactly where the question should be. Worse, it answered a
        question nobody asked while withholding the one that matters: WHERE THEY
        LEFT OFF.

        Natalie's last turn is what the child was in the middle of answering, so
        it is restored where it was when they closed the laptop — the live turn,
        above the composer, thread behind it. The screen looks like they never
        left, which is the only version of "pick up where you left off" that does
        not make the child reconstruct it.

        Held out of `messages` for the same reason a reply is held out while it
        is still being spoken: live or historical, never both, or it draws twice.
      */
      /*
        The end-of-session state OUTRANKS both, because it is the only one of
        the three that closes the composer. Doc 12 §7's exhausted budget is not
        a failure and gets no error surface: the stage draws the "great work
        today" summary, which is doc 07's break-nudge and the cost ceiling being
        the same control. A child is never shown a limit, a count, or a price.
      */
      /*
        A STALE FAILURE DOES NOT SURVIVE A SUCCESSFUL HYDRATE.

        `s.state` carried whatever the last turn ended on, and the store is
        module-level, so a `retry` from a request that timed out ten minutes
        ago came straight back the next time the screen mounted: the child
        walked in to "I couldn't reach Natalie just then" and a Try again
        button, on the FIRST frame, while the stage beside it still read
        "Natalie's getting ready…". Two panes contradicting each other, and the
        error was the one that had already been disproved — this code is
        running because the server just answered.

        So `retry` and `signed-out` are dropped here. They are the two states
        the snapshot itself refutes; every other state is a real description of
        where the conversation is and is kept.
      */
      state: sessionComplete
        ? DONE_FOR_TODAY
        : lastTutorTurn !== undefined
          ? { kind: 'speaking' as const, utterance: { text: lastTutorTurn.text, restored: true } }
          : s.state.kind === 'retry' || s.state.kind === 'signed-out'
            ? { kind: 'presence' as const }
            : s.state,
      /*
        REPLACED, not merged.

        The server is the conversation; this store is a view of it. Merging
        would mean inventing a reconciliation rule for two devices that appended
        while offline, and the honest version of that rule is "ask the server",
        which is what this does. A turn typed here and not yet persisted is the
        only thing at risk, and it is at risk for one round trip.
      */
      messages: [
        /*
          The problem leads, on every device.

          `start` seeds it locally when the thread is empty, and this replaces
          the thread wholesale — so without re-seeding here, a hydrate would
          delete the question on a fresh session and never show it on a resumed
          one. Keyed on the session rather than the clock so it is the same
          bubble on both devices instead of two different ids for one question.
        */
        ...(problemText.length > 0
          ? [{ id: `problem-${snapshot.sessionId}`, role: 'tutor' as const, text: problemText }]
          : []),
        ...history.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        attachments: m.attachments.map((a) => ({
          id: a.id,
          kind: a.kind,
          /*
            The REMOTE url when the bytes have landed, and the attachment's own
            id when they have not. A second device has no access to the first
            one's `blob:`/`file:` uri, so a turn whose upload is still draining
            renders as pending rather than as a broken picture.
          */
          uri: a.url ?? '',
          name: a.name,
          mimeType: a.mimeType,
          durationSec: a.durationSec,
          transcript: a.transcript,
          expiresAt: a.expiresAt,
          storageKey: a.storageKey,
        })),
        })),
      ],
    }));
  },

  setPresenceLive: (live) => {
    if (get().presenceLive !== live) set({ presenceLive: live });
  },
  clearStaleFailure: () => {
    const { kind } = get().state;
    if (kind === 'retry' || kind === 'signed-out') set({ state: { kind: 'presence' } });
  },
  start: (problem, isReading = false) => {
    // A new problem starts with no verdict behind it.
    voiced = [];
    set((s) => ({ lastOutcome: null, reply: '', hushed: false, sessionGeneration: s.sessionGeneration + 1 }));
    const p = problem ?? '';
    const skillTitle = inferSkillTitle(p);
    set((s) => {
      const mastery = s.masteryBySkill[skillTitle] ?? DEFAULT_TRACING.prior;
      const attempts = s.attemptsBySkill[skillTitle] ?? 0;
      return {
        // `coach` is called the moment a problem lands and owns the surface from
        // there. The canned two-rung hint ladder this used to open with is gone:
        // hinting is the pedagogy contract's job now (doc 18 §3 layer 1), and a
        // fixed ladder underneath a model that scaffolds properly is a second
        // way to do one thing.
        state: { kind: 'thinking' },
        problem: p,
        problemIsReading: isReading,
        /*
          The problem is the FIRST message, not just live state.

          It used to live only in the state block, so the moment a child
          answered, the thing they were answering scrolled out of existence.
          A child re-reading the question halfway through working it out is not
          an edge case — it is what working something out looks like.

          Seeded only when the session has a problem and the thread is empty, so
          resuming a conversation does not staple a duplicate to the top.
        */
        messages:
          p && (s.messages.length === 0 || s.problem !== p)
            ? [...s.messages, { id: `problem-${Date.now()}`, role: 'tutor' as const, text: p }]
            : s.messages,
        skillTitle,
        mastery,
        attempts,
        hintDepth: 0,
      };
    });
  },
  /*
    The cap is enforced HERE, not in the composer.

    The picker can hand back several images at once and a screen could call this
    directly, so a check that lives in the button is a check with a way around
    it. The composer separately hides the attach control at the cap — that is
    the courtesy; this is the rule.
  */
  say: (message) => {
    // A new learner turn is the barge-in signal: stop whatever Natalie is saying
    // so the child is not competing with the previous reply.
    audioQueue.stop();

    set((s) => {
      const standing = s.state.kind === 'speaking' ? s.state.utterance.text : s.reply;
      return {
      ...s,
      /*
        THE STANDING REPLY BECOMES HISTORY HERE, ahead of the turn that
        supersedes it.

        Natalie's turns were never in `messages` at all — `coach` only set
        `state.utterance`, which the stage draws as the live bubble, so each
        reply was overwritten by the next and a child could scroll back through
        only their own half of the conversation. The comment on `messages` said
        tutor turns "are appended by the stream itself"; nothing ever did.

        It has to happen on the CHILD's turn rather than at the start of the
        next coaching call, and that ordering is the whole subtlety: `handleSend`
        says the learner message first and asks for coaching second, so flushing
        inside `coach` filed each reply AFTER the question that followed it. The
        thread read answer-then-question. Verified on screen, which is the only
        way that class of mistake shows up.

        A tutor turn is live or historical and never both — appending while the
        utterance still stands would draw it twice, once from `messages` and
        once from the stage.
      */
      messages: [
        ...s.messages,
        ...(standing.length > 0
          ? [{ id: `tutor-${Date.now()}`, role: 'tutor' as const, text: standing }]
          : []),
        { ...message, id: message.id ?? `${Date.now()}-${s.messages.length}` },
      ],
      reply: '',
      };
    });
  },

  addAttachment: (attachment) =>
    set((s) => {
      if (attachment.kind === 'image' && countImages(s.attachments) >= MAX_TUTOR_IMAGES) return s;
      return { ...s, attachments: [...s.attachments, attachment] };
    }),

  removeAttachment: (id) =>
    set((s) => ({ ...s, attachments: s.attachments.filter((a) => a.id !== id) })),

  setAttachmentTranscript: (id, transcript) =>
    set((s) => ({
      ...s,
      attachments: s.attachments.map((a) => (a.id === id ? { ...a, transcript } : a)),
      messages: s.messages.map((m) =>
        m.attachments?.some((a) => a.id === id)
          ? { ...m, attachments: m.attachments.map((a) => (a.id === id ? { ...a, transcript } : a)) }
          : m,
      ),
    })),

  coach: async (message, image) => {
    const { lastOutcome } = get();
    const { problem, problemIsReading, state, sessionId, sessionGeneration } = useTutorStore.getState();
    const isCurrentTurn = () => get().sessionGeneration === sessionGeneration && get().state.kind !== 'ended' && get().problem === problem;

    /*
      The floor under the closed composer.

      `hydrate` already put the stage in `ended` when the gateway said the day
      was done, and the stage draws no composer in that state — so this branch
      should be unreachable. It is here because "should be unreachable" is what
      the screen believes and this store is what a second entry point would call:
      the ONE thing that must never happen is a spent day producing an error
      surface, and the cheapest way to guarantee it is to never make the call.
      The gateway refuses it too, silently; this is what keeps the badge from
      sitting on "Thinking" while it does.
    */
    if (state.kind === 'ended') return;

    const turn = ++turns;
    openTurn = turn;
    voiced = [];
    set({ state: { kind: 'thinking' }, hushed: false });

    /*
      Called from every exit that ends with a reply the child can read, which is
      not the same set as "the loop finished".

      I first put this after the loop and it never ran once: the terminal frame
      hits the bare `return` below, so a normal, successful turn leaves through
      the middle of the loop and skips everything after it. The learner's half
      of the conversation persisted and Natalie's silently did not — visible
      only by reading the session back off the server, because on screen the
      reply was right there.

      `blocked` and `unavailable` are deliberately NOT here. A withheld turn is
      not a turn, and storing it would resume a child into a conversation that
      contains the moment the plane stopped it.
    */
    const remember = (text: string) => {
      if (text.length === 0) return;
      const { sessionId } = useTutorStore.getState();
      if (sessionId === null) return;
      // Fire-and-forget: the reply is already on screen and already through the
      // plane, so a slow write must not hold the child up and a failed one
      // costs a resume, not a turn.
      void postMessage({ sessionId, role: 'tutor', text });
    };

    // A new coaching turn starts; anything still queued for the previous turn
    // is now stale and should be stopped as soon as the queue tracks the active
    // source for barge-in.
    audioQueue.stop();

    let spoken = '';
    /*
      The stall budget (doc 29 §8: "short client timeout with a graceful line,
      not an infinite spinner").

      `fetch` never times out on its own, so a connection that opens and dies —
      the ordinary failure on a room's congested network — used to leave this
      promise pending forever with the stage on "Thinking" and no exit but
      killing the app. Aborting is what turns that into the `retry` branch
      below, which is a sentence and a button.

      Re-armed rather than a single deadline: the first window covers the wait
      for headers, and every frame that arrives buys another window, so a long
      healthy turn is never cut off and a silent socket never hangs.
    */
    const controller = new AbortController();
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    const armStall = (ms: number): void => {
      if (stallTimer !== undefined) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => controller.abort(), ms);
    };
    armStall(COACH_RESPONSE_TIMEOUT_MS);

    try {
      const response = await streamFetch(`${API_URL}/api/tutor/coach`, {
        signal: controller.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        /*
          The session travels so a safety event can point at the conversation it
          came from — doc 07 §S26 offers a guardian an excerpt, and an alert with
          nothing to open is an alert a parent cannot act on. It is a handle and
          not an identity: the server files the event against whoever the cookie
          says this is, so naming someone else's session mislabels only your own
          row. `null` before the session resolves, which is a real case on the
          opening turn.
        */
        body: JSON.stringify({
          problem,
          message,
          sessionId: sessionId ?? undefined,
          /*
            Both halves of "this text was read off a page". The flag is what lets
            the coach reason about a `÷` the recogniser could not write; the
            photograph, on the turn it was taken, is what lets it just look. Sent
            only when true and only when present — an absent field is the same
            state as false to the route's validator, and a body that named them
            on every turn would put `image: null` on the wire for a session that
            never took a photo.
          */
          ...(problemIsReading ? { problemIsReading: true } : {}),
          ...(image ? { image } : {}),
          ...(lastOutcome ? { lastOutcome } : {}),
        }),
      });
      /*
        401 IS "SIGN IN", NOT "TRY AGAIN". The proxy answers an expired session
        with a status rather than a redirect to the login page (apps/web/
        proxy.ts), so this is the one failure the client can name — and naming
        it is the difference between a child pressing a button that 401s again
        and one that takes them somewhere.
      */
      if (!isCurrentTurn()) {
        controller.abort();
        return;
      }
      if (response.status === 401) {
        audioQueue.stop();
        set({ state: { kind: 'signed-out' } });
        return;
      }
      if (!response.ok) throw new Error(`Server returned ${response.status}`);
      armStall(COACH_STALL_TIMEOUT_MS);

      for await (const event of readCoachEvents(response)) {
        if (!isCurrentTurn()) {
          controller.abort();
          return;
        }
        armStall(COACH_STALL_TIMEOUT_MS);
        if (event.kind === 'chunk') {
          spoken += event.text;
          const tone = event.voice?.tone;
          set({
            state: { kind: 'speaking', utterance: { text: spoken } },
            reply: spoken,
            currentTone: tone && isToneKey(tone) ? tone : null,
          });
          if (event.voice) {
            voiced.push({ text: event.text, voice: event.voice });
            if (!get().hushed) audioQueue.enqueue(event.text, event.voice);
          }
          continue;
        }
        if (event.kind === 'replace') {
          /*
            STOP FIRST, THEN SPEAK THE RETRACTION. `stop()` drops whatever was
            still queued from the withdrawn turn — a child must not hear the
            sentence the plane just took off their screen — and the new one is
            enqueued after it, into an empty queue.
          */
          audioQueue.stop();
          // A retraction, not an append: the plane withdrew what came before it.
          // And said aloud even to a child who had pressed Stop.
          voiced = event.voice ? [{ text: event.text, voice: event.voice }] : [];
          set({ state: { kind: 'speaking', utterance: { text: event.text } }, reply: event.text, hushed: false });
          /*
            AND SHE SAYS IT. Until this, every retraction was silent: the
            pedagogy withhold, the redirects and the refusals all appeared as
            text while Natalie went quiet — which is the moment a child is most
            likely to wonder what just happened. `event.voice` is absent for the
            crisis script by design (its audio is baked, never live-rendered),
            so that one stays silent here and needs its own fix.
          */
          if (event.voice) {
            audioQueue.enqueue(event.text, event.voice);
          } else if (event.piece !== undefined) {
            /*
              THE CRISIS SCRIPT, AND IT IS THE ONLY THING THAT TAKES THIS PATH.
              Pre-rendered, never tagged, never live: `BAKED_PIECES` marks it
              `crisis: true`. Until this line it was rendered as text and
              nothing played it — the hardest sentence in the product arrived in
              silence.
            */
            void audioQueue.speakBaked(event.piece);
          }
          remember(event.text);
          return;
        }
        if (event.kind === 'blocked') {
          audioQueue.stop();
          voiced = [];
          set({ state: { kind: 'paused', since: Date.now() }, reply: '' });
          return;
        }
        if (event.kind === 'unavailable') {
          audioQueue.stop();
          // Retryable, not fail-closed. `paused` is the plane's terminal state
          // and it locks the composer; a missing key or a vendor blip must not
          // put a child in it.
          set({ state: { kind: 'retry' }, reply: '' });
          return;
        }
        // The terminal frame. This is how a NORMAL turn leaves the loop.
        remember(spoken);
        return;
      }
    } catch {
      if (!isCurrentTurn()) return;
      audioQueue.stop();
      // A transport failure is retryable, and an aborted stall arrives here as
      // one. Only a Safety Plane decision earns the terminal paused state.
      set({ state: { kind: 'retry' } });
      return;
    } finally {
      // Every exit above returns from inside the try, including the normal one,
      // so the timer is cleared here or not at all — a live timer would abort
      // the NEXT turn's controller-free work and, on native, hold a task alive.
      if (stallTimer !== undefined) clearTimeout(stallTimer);
      if (openTurn === turn) {
        openTurn = 0;
        // A stopped voice never drains, so its turn is settled here instead.
        if (get().hushed && get().state.kind === 'speaking') set({ state: { kind: 'presence' } });
      }
    }

    // The stream ended without a terminal frame — a dropped connection. The
    // partial turn stays on screen because it already passed the plane, but a
    // turn with nothing in it is the paused state.
    if (!isCurrentTurn()) return;
    if (!spoken) {
      set({ state: { kind: 'retry' } });
      return;
    }
    remember(spoken);
  },
  respond: (isCorrect) => set((s) => {
    const nextAttempts = s.attempts + 1;
    // Remembered for the coach turn that follows: the route picks Natalie's
    // tone from it (celebrate after a hit, gentle after a miss).
    const lastOutcome = isCorrect ? 'correct' : 'incorrect';
    const nextMastery = traceAttempt(s.mastery, isCorrect);
    // No `state` here on purpose. Two writers to one surface race, and the one
    // that wins is whichever network call returned last — so the coaching turn
    // is the only writer and this is bookkeeping ProgressScreen reads.
    return {
      lastOutcome,
      mastery: nextMastery,
      attempts: nextAttempts,
      masteryBySkill: { ...s.masteryBySkill, [s.skillTitle]: nextMastery },
      attemptsBySkill: { ...s.attemptsBySkill, [s.skillTitle]: nextAttempts },
    };
  }),
  setTutorPresence: (presence) => set({ tutorPresence: presence }),
  hush: () => {
    if (get().state.kind !== 'speaking') return;
    audioQueue.stop();
    set(openTurn === 0 ? { state: { kind: 'presence' } } : { hushed: true });
  },
  sayAgain: () => {
    const { reply, state } = get();
    if (openTurn !== 0 || voiced.length === 0 || reply.length === 0) return false;
    if (state.kind !== 'presence' && state.kind !== 'speaking') return false;
    audioQueue.stop();
    set({ state: { kind: 'speaking', utterance: { text: reply } }, hushed: false });
    for (const { text, voice } of voiced) audioQueue.enqueue(text, voice);
    return true;
  },
}));

/*
  SPEAKING ENDS WHEN THE SOUND DOES.

  `remember(spoken)` is the normal exit from the coach loop and it sets no new
  state, so the badge read "Speaking" until the learner sent again — minutes
  after she had stopped. The turn's TEXT being complete and her still talking
  are two different facts, and only the audio queue knows the second one.

  `presence` ("Here"), not `listening`: listening means the mic is open (§3.5),
  which is a different thing again.
*/
audioQueue.onDrained(() => {
  const store = useTutorStore.getState();
  if (store.state.kind === 'speaking') useTutorStore.setState({ state: { kind: 'presence' } });
});

/**
 * The two kinds that END a session rather than describe a moment in one.
 *
 * `retry` and `signed-out` are deliberately absent: both describe a REQUEST,
 * `hydrate` drops them on the next successful load, and a child who reconnects
 * must find their working where they left it. `paused` is absent for the same
 * reason from the other side — the plane's hold is a state the session comes
 * back from.
 */
const SESSION_OVER: ReadonlySet<TutorStageState['kind']> = new Set(['ended', 'crisis']);

/*
  AND THE BOARD ENDS WITH IT.

  `board-session`'s registry is module-level so that the 2D screen and the
  spatial screen can share one document across a route change that unmounts one
  tree before mounting the other — which means no React cleanup may destroy it
  and no React cleanup does. Something outside the trees has to say when the
  board is over, and the only thing that knows is the store holding the state
  that says the session is.

  Written as a subscription for the same reason the drained-audio rule above is:
  the transition is what matters, not the caller. `ended` is entered from
  `hydrate` today and `crisis` from nowhere yet (the plane's crisis script
  arrives as a `replace` frame and leaves the stage speaking) — wiring this to
  the one call site that exists today would leave the terminal state that does
  not exist yet holding a child's board open forever, and nobody would find it.

  THE DRAFT KEY GOES TOO. A board opened before the server row existed lives
  under `DRAFT_BOARD_KEY`, and `tutor-workbench` RELEASES that hold when the id
  arrives without disposing it — correctly, since release must survive a route
  gap. It is the same child's working under a second key, and this is the only
  place that ever ends it. When `sessionId` is null the two keys are the same
  string and the second call finds nothing, which is the intended no-op.
*/
useTutorStore.subscribe((state, previous) => {
  if (state.state.kind === previous.state.kind) return;
  if (!SESSION_OVER.has(state.state.kind)) return;
  disposeBoardSession(boardSessionKey(state.sessionId));
  disposeBoardSession(DRAFT_BOARD_KEY);
});

