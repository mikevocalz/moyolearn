'use client';
// TutorScreen — the captured problem flows here for the S9 session.
//
// Two things happen when the learner sends a turn, and only one of them is
// visible. `coach` streams what Natalie says; `checkAnswer` updates the student
// model behind it. They are deliberately not chained: the coaching turn must
// not wait on a mastery write, and a mastery write must not be skipped because
// a model call was slow.
// SOT: docs/pack/24-homework-capture-spec.md §5 · docs/pack/23-tutorstage-handoff.md §3 · docs/pack/18-tutor-ai-stack.md §3
// SOT-KEYWORDS: tutor screen capture handoff tutorstage session coach stream age band next problem
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'solito/navigation';
import { TutorStage, WhiteboardSheet, XrBoardButton, hasWorkPane, isCollapsed, useSizeClass, useWindowSizeClass, useReducedMotion, type ResolvedTutorPresence, buttonLook } from '../../components';
import { Button } from '@nyc-tron/ui/components/Button';
import { Text, View } from '@acme/ui/html';
import {
  useCaptureStore ,
  useWorksheetStore,
  currentPrompt,
  isCurrentWorksheetQuestion,
  isLeftoverWorksheetProblem,
  outcomeForAdvance,
  questionIndexForPrompt,
} from '../capture';
import type { HomeworkSubmissionView } from '../homework/homework.types.ts';
import { nextUndoneIndex } from '../homework/homework-prior-work.ts';
import { buttonSizeForBand, type AgeBand } from '../capture';
import { countImages, MAX_TUTOR_IMAGES } from '../../components';
import { useAppSession } from '../../providers/session';
import { useTutorStore } from './tutor.store';
import { isOnWorksheetCursor } from './resume-problem';
import { API_URL, recommendedTutorPresenceFor } from './tutor-constants.ts';
import { TutorAvatar } from './tutor-avatar';
import { markTurnSent, noteKeystroke, setRecording } from './tutor-cues';
import { audioQueue } from './tutor-audio';
import { pickNoteImage } from '../schedule/pick-note-image';
import { pickCamera } from './pick-camera';
import { TutorOpening } from './tutor-opening';
import { TutorWorkbench } from './tutor-workbench';
import { TutorWorkCanvas, hasWorkToShow } from './tutor-work-canvas';
import { boardImageUri } from './board-image';
import { pickFile } from '../editor/pick-file';
import { useAudioStore } from '../editor/audio.store.ts';
import { readAttachment } from '../capture/read-attachment';
import {
  readyForEvaluation,
  readinessForTurn,
  type AssessmentReadiness,
} from '../capture/assessment-readiness';
import { photographForModel } from '../capture/photograph-for-model';
import { readDocumentAt } from '../capture/read-document-at';
import { transcribe } from '../capture/transcribe';
import { useUploadQueue, setUploadReporter } from '../media';
import { patchAttachment, postMessage } from './session.client.ts';
import { useXrSession } from './xr-session.store.ts';
import { canOpenSpatialBoard } from './xr-capability.ts';

/**
 * The breath between her sentences, per band, milliseconds. A six-year-old
 * needs the full stop to land before the next sentence starts; a teen hears
 * the same pause as slow. Voice RATE is the server's (doc 32 band modulation);
 * this is the silence between rates.
 */
const SENTENCE_PAUSE_MS: Record<AgeBand, number> = {
  young: 750,
  child: 600,
  teen: 450,
  adult: 350,
};

export interface TutorScreenProps {
  ageBand?: AgeBand;
}

/**
 * What the "give me something to work on" request has told us so far.
 *
 * Four states rather than a boolean, because the three ways of having no
 * problem are not the same thing to a child: still fetching, fetched and there
 * is nothing open, and could not fetch. The old boolean collapsed all three
 * into one sentence, so a network failure and an empty account looked
 * identical — and neither offered a way out.
 *
 * An unauthenticated answer (401) resolves to `empty`, not to `error`:
 * no session means there is nothing open to resume, and offering "try again"
 * for a state that retrying cannot change is a loop dressed as a fix. The way
 * forward is the same one the contract names — snap something.
 */
type NextProblem = 'idle' | 'loading' | 'empty' | 'error';

/**
 * The neutral surface the stage falls back to while she is still arriving —
 * see `stageState` below. Module scope so it is one object rather than a new
 * one per render, which would re-render the stage on every frame of a lesson.
 */
const PRESENCE_STATE = { kind: 'presence' } as const;

export function TutorScreen({ ageBand: ageBandProp }: TutorScreenProps) {
  const { activeContext, user } = useAppSession();
  const learnerId = activeContext.kind === 'learner'
    ? (activeContext.learnerId ?? user?.id ?? '')
    : '';
  const worksheet = useWorksheetStore((s) => s.current);
  const worksheetOwner = useWorksheetStore((s) => s.ownerId);
  const worksheetSync = useWorksheetStore((s) => s.status);
  const restoreWorksheet = useWorksheetStore((s) => s.restore);
  const hydrateWorksheet = useWorksheetStore((s) => s.hydrate);
  const linkWorksheetSession = useWorksheetStore((s) => s.start);
  // Resolve the learner's presentation band from the session before rendering.
  // No implicit `teen` fallback: an unknown band is treated as the adult (9-12)
  // register so a missed context does not hand a high-schooler a childish shell.
  const ageBand = ageBandProp ?? activeContext?.gradeBand ?? 'adult';
  const router = useRouter();
  const problem = useCaptureStore((s) => s.problem);
  const setProblem = useCaptureStore((s) => s.setProblem);
  // Mirrored alongside the text, not derived from it: by the time the tutor has
  // the string, a photographed problem and a served one look the same.
  const problemIsReading = useCaptureStore((s) => s.problemIsReading);
  const problemEvidence = useCaptureStore((s) => s.problemEvidence);
  useEffect(() => {
    if (!learnerId) return;
    // The device copy first, synchronously, so the question bar paints with the
    // problem; then the server's cursor, which also flushes moves made offline.
    restoreWorksheet(learnerId);
    void hydrateWorksheet(learnerId);
  }, [learnerId, restoreWorksheet, hydrateWorksheet]);
  const worksheetPrompt = worksheet ? currentPrompt(worksheet) : null;
  const allPriorDone = Boolean(worksheet && worksheetOwner === learnerId &&
    worksheet.status === 'complete' && worksheet.questions.length > 0 &&
    worksheet.questions.every((question) => question.priorWork === 'complete') &&
    (!problem || (problemIsReading && questionIndexForPrompt(worksheet, problem) >= 0)));
  useEffect(() => {
    if (!allPriorDone) return;
    useTutorStore.getState().endForPriorWork();
  }, [allPriorDone]);
  // Prompt equality alone conflates two identical worksheet questions; the
  // evidence handle resolves the cursor's real question when wording repeats.
  const activeWorksheet =
    worksheet && worksheetOwner === learnerId && worksheetPrompt !== null && problemIsReading &&
    isCurrentWorksheetQuestion(worksheet, problem, problemEvidence)
      ? worksheet
      : null;
  // Completion has no next prompt, but its progress and sync status still belong
  // beside the problem the learner just finished.
  const progressWorksheet = activeWorksheet ?? (
    worksheet && worksheetOwner === learnerId && worksheet.status === 'complete' &&
    problemIsReading && questionIndexForPrompt(worksheet, problem) >= 0
      ? worksheet
      : null
  );
  const nextWorksheetIndex = progressWorksheet
    ? nextUndoneIndex(progressWorksheet.questions, progressWorksheet.currentIndex)
    : -1;
  const nextWorksheetQuestion = progressWorksheet?.questions[nextWorksheetIndex];
  const {
    state,
    start,
    coach,
    hintDepth,
    attachments,
    addAttachment,
    removeAttachment,
    setAttachmentTranscript,
    messages,
    say,
    hydrate,
    clearStaleFailure,
    presenceLive,
    sessionId,
    skillTitle,
    tutorPresence,
    setTutorPresence,
    currentTone,
  } = useTutorStore();
  const [nextProblem, setNextProblem] = useState<NextProblem>('idle');
  const sizeClass = useSizeClass();
  const windowClass = useWindowSizeClass();
  const reducedMotion = useReducedMotion();

  const startedProblem = useRef<string | null>(null);
  useEffect(() => {
    if (allPriorDone) return;
    const key = String(problemIsReading) + ':' + (problem ?? '');
    if (startedProblem.current === key) return;
    startedProblem.current = key;
    start(problem, problemIsReading);
  }, [problem, problemIsReading, allPriorDone, start]);

  useEffect(() => {
    audioQueue.setSentencePause(SENTENCE_PAUSE_MS[ageBand]);
  }, [ageBand]);

  /*
    THE AUTO RESOLUTION, WHICH UNTIL NOW NEVER RAN.

    The store seeded a concrete `compact`, so this whole expression was dead:
    every learner got the 6–12 register regardless of band, and Reduce Motion
    never demoted anyone. The store now seeds `auto` (see the note there) and
    the priority order below is the spec's, §1:

      1. an explicit learner choice — anything that is not `auto` — wins outright
      2. reduced motion → `audio-only`, never `visible`
      3. screen size — a phone-width window keeps the face small, and a
         pane-width one keeps her pane SHUT (rule 3 read the other way; see
         below)
      4. grade band — K–2 and 3–5 open with her revealed, 6–12 workspace-forward

    A K–2 learner on a phone lands on `compact`, not `visible`: she is not
    hidden, she is on the rail with her mark and her status, one press from
    filling the top of the screen. That is the difference the whole reveal
    design exists to make honest.
  */
  /*
    SHE IS REVEALED WHERE THERE IS ROOM FOR HER — Mike's amendment, 2026-09-03.

    This block used to demote `visible` to `compact` at pane width as well as on
    a phone, on the argument that opening a whole column for her is a decision
    the learner has not made. That argument holds for a column taken from the
    conversation. It does not hold once the pane composition is the layout: the
    third column exists and is hers, and demoting her there meant a learner on
    the device this was designed for met an empty alcove and a "Show Natalie"
    button — the one place with the most room for her was the one place she was
    not.

    The phone demotion stays, and it is the one that was actually load-bearing:
    at that width `visible` means she fills the top of the conversation, so a
    K–2 learner gets her mark on the rail and one press to bring her up.
  */
  const panes = !isCollapsed(windowClass);
  /*
    Whether the board has a column of its own. The SAME predicate `TutorStage`
    uses, imported rather than restated — the two have to agree, and at a width
    where they did not the learner would get the board twice or not at all.
  */
  const workPane = hasWorkPane(windowClass);
  const base = recommendedTutorPresenceFor(ageBand);
  const resolvedTutorPresence: ResolvedTutorPresence =
    tutorPresence === 'auto'
      ? reducedMotion
        ? 'audio-only'
        : base === 'visible' && sizeClass === 'compact' && !panes
          ? 'compact'
          : base
      : tutorPresence;

  /*
    The reassurance line, and it is only for the bands that need it.

    A six-year-old who collapses Natalie and then hears her keep talking has to
    be told, in words, that this is on purpose and she can still hear them. A
    9–12 learner reading "Listening" already knows, and a redundant line on a
    workspace-forward surface is noise. This is the age-band difference on this
    screen: density, not a different screen.
  */
  const presenceAssurance =
    ageBand === 'young' || ageBand === 'child'
      ? resolvedTutorPresence === 'visible'
        ? undefined
        : 'She can still hear you. You can hear her too.'
      : undefined;

  /*
    RESUME BEFORE ANYTHING ELSE.

    A child does homework on the family laptop and finishes it on a phone in the
    car, and until this ran the conversation did not survive a page RELOAD, let
    alone a change of device: the store was a bare `create` with no persistence
    and Natalie's half was never recorded at all.

    The conversation belongs to the learner rather than to the tab, so both
    devices ask the same question — "what is my open session" — and the server
    answers it from `ctx`. Nothing about identity travels.
  */
  const [resumed, setResumed] = useState(false);
  // A problem changes when the learner advances the worksheet. Hydration must
  // happen once on entry, not re-fetch a stale session after every next press.
  const hydratedOnce = useRef(false);
  useEffect(() => {
    if (allPriorDone) { setResumed(true); return; }
    if (hydratedOnce.current) return;
    hydratedOnce.current = true;
    /*
      A FAILURE FROM A PREVIOUS VISIT IS NOT THIS VISIT'S STATE.

      The store outlives the screen, so `{ kind: 'retry' }` — "I couldn't reach
      Natalie just then" plus a Try again button — came back the instant the
      screen re-mounted, on the FIRST frame, while the stage beside it still
      read "Natalie's getting ready…". Two panes telling the child opposite
      things, and the error was about a request nobody had made yet.

      Cleared on the way in, before the hydrate that may or may not answer.
      Nothing is lost: the turn it referred to is already in the thread, the
      composer is open either way, and if this visit's request fails too, the
      same retry comes back in a second and a half — earned this time.
    */
    clearStaleFailure();
    // Worksheet identity, not the reading flag: a photo sets that flag too. An
    // unchanged, unambiguous current prompt also counts, so a sheet migrated to
    // new question ids keeps coaching on the question it shows.
    const sheet = useWorksheetStore.getState();
    const evidence = useCaptureStore.getState().problemEvidence;
    const onCursor = sheet.ownerId === learnerId && sheet.current !== null &&
      (isOnWorksheetCursor(sheet.current, evidence) || isCurrentWorksheetQuestion(sheet.current, problem, evidence));
    void hydrate(problem ?? '', onCursor).finally(() => setResumed(true));
  }, [problem, learnerId, allPriorDone, hydrate, clearStaleFailure]);

  /*
    Points a stored attachment at its bytes the moment the queue lands them.

    The upload drains AFTER the turn is written — deliberately, so the tutor
    answers while the transfer is still going — which means the message exists
    for a while with no url on it. The other device shows that turn as pending
    and picks the picture up on its next read. Registered once, at the surface
    that owns the session, because the reporter is process-wide.
  */
  useEffect(() => {
    setUploadReporter((completed) => {
      if (completed.messageId === undefined || completed.attachmentId === undefined) return;
      void patchAttachment({
        sessionId: completed.sessionId,
        messageId: completed.messageId,
        attachmentId: completed.attachmentId,
        url: completed.url,
        storageKey: completed.storageKey,
      });
    });
  }, []);

  const requestNextProblem = useCallback(() => {
    setNextProblem('loading');
    fetch(`${API_URL}/api/tutor/next`, { credentials: 'include' })
      .then(async (res) => {
        // No session is not a breakage. 401/403 means there is nothing open to
        // resume, which is exactly the state the empty surface describes, and
        // "try again" against it would retry the same answer forever.
        if (res.status === 401 || res.status === 403) {
          setNextProblem('empty');
          return;
        }
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const data = (await res.json()) as {
          problem: string;
          skillTitle: string;
          evidence?: { questionId: string; revision: string };
        };
        // The handle travels with the text. Optional on the way in because a
        // deployed client can outlive the server version that started issuing
        // one, and a missing handle is an ungraded turn rather than a crash.
        setProblem(data.problem, false, data.evidence ?? null);
        setNextProblem('idle');
      })
      .catch(() => {
        setNextProblem('error');
      });
  }, [setProblem]);

  /*
    Asked ONCE, then it is the learner's move.

    Keyed on a ref rather than on `nextProblem`, because an effect that re-runs
    on the state its own request sets is a retry loop: a server that is down
    would be hit on every render, and a child would watch the screen flicker
    between "loading" and "that didn't load". The retry is a button they press.
  */
  const askedForProblem = useRef(false);
  useEffect(() => {
    if (problem || allPriorDone || askedForProblem.current) return;
    // An empty device is still asking the server for an assigned sheet. Asking
    // for practice now would race it: a guardian's all-marked upload resolves to
    // the all-done state, and a practice problem landing first would replace it.
    // Read fresh rather than from `worksheetSync`: the entry hydrate above sets
    // `syncing` in this same commit, after this render captured the old status.
    if (learnerId && useWorksheetStore.getState().status === 'syncing') return;
    askedForProblem.current = true;
    requestNextProblem();
  }, [problem, allPriorDone, requestNextProblem, learnerId, worksheetSync]);

  // The opening turn. Doc 29 §8's demo arc turns on the first thing a child sees
  // being a question rather than a solution, so the coaching starts on arrival
  // rather than waiting for the learner to type something first.
  const opened = useRef(false);
  useEffect(() => {
    // Reopening an all-marked sheet is owned by presentWorksheetQuestion below.
    // Do not also issue a first-visit greeting when that sheet is unticked.
    if (allPriorDone) { opened.current = true; return; }
    if (!problem || !resumed || opened.current) return;
    /*
      ONLY WHEN THERE IS NOTHING TO RESUME.

      This fired on every mount, which was harmless while the conversation died
      with the tab and is not now: a resumed session would get a fresh opening
      turn appended on every reload, so a child returning to their homework
      three times would find Natalie had introduced the problem three times.

      Gated on hydration having finished rather than on `messages` being empty
      at first paint — the thread is empty for the round trip either way, and
      opening on that would race the resume and duplicate exactly what it is
      meant to prevent.
    */
    opened.current = true;
    /*
      "NOTHING TO RESUME" IS NOT "THE THREAD IS EMPTY".

      This read `messages.length > 0`, and the thread is never empty on this
      screen: both `start` and `hydrate` seed the PROBLEM as the first bubble so
      a child can re-read the question mid-working. That made the guard
      unconditionally true — the opening turn never fired on any session, and
      because `start` sets `thinking` and only a coaching turn leaves it, the
      stage sat on "Thinking" with the composer locked behind "Natalie is
      thinking". Forever, silently, with no request in the server log to explain
      it.

      A resume is a prior CONVERSATION turn, and it can be in either of two
      places. Both seeders key the question bubble `problem-…` and nothing else
      does, so that prefix is the one thing in `messages` that is not somebody's
      turn. The other place is `state`: `hydrate` deliberately holds a TRAILING
      tutor turn out of the thread and restores it as the live utterance, so a
      session whose last event was Natalie speaking has an empty-looking thread
      and must still not be opened again — that is the duplicate-greeting the
      original guard was written to stop.
    */
    const { messages, state } = useTutorStore.getState();
    const restoredTurn = state.kind === 'speaking' && state.utterance.restored === true;
    const hasPriorTurns =
      restoredTurn || messages.some((message) => !message.id.startsWith('problem-'));
    if (hasPriorTurns) return;
    void coach('');
  }, [problem, allPriorDone, resumed, coach]);

  async function recordAttempt(p: string, answer: string, depth: number, sourceReadiness: AssessmentReadiness): Promise<void> {
    if (!readyForEvaluation(sourceReadiness)) return;
    try {
      const res = await fetch(`${API_URL}/api/tutor/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          problem: p,
          answer,
          hintDepth: depth,
          sourceReadiness,
          // Read at send time, not captured when the turn started: a problem
          // replaced mid-turn must not be answered with the previous
          // question's handle.
          evidence: useCaptureStore.getState().problemEvidence ?? undefined,
        }),
      });
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = (await res.json()) as { isCorrect: boolean | null };
      if (typeof data.isCorrect === 'boolean' && useCaptureStore.getState().problem === p) useTutorStore.getState().respond(data.isCorrect);
    } catch {
      // A network failure cannot authorize a grade or update local mastery.
    }
  }

  /**
   * What a turn is carrying, beyond the words and the tray.
   *
   * `fromBoard` is the one distinction the send path could not make on its own,
   * and getting it wrong is not cosmetic. Every other image a child attaches is
   * a QUESTION — they point a camera at the thing they are stuck on — so the
   * reading replaces the session's problem. A board is the opposite: it is
   * their WORKING on the problem the session already has. Left undistinguished,
   * a child who wrote "6" on the board would have had `6` installed as the new
   * problem, and Natalie would have started coaching them on the number six.
   */
  interface SendOptions {
    fromBoard?: boolean;
  }

  const handleSend = (message: string, { fromBoard = false }: SendOptions = {}) => {
    const trimmed = message.trim();
    const staged = attachments;
    if (!trimmed && staged.length === 0) return;

    /*
      Photos are READ before the turn goes out, and their text becomes part of
      it. This is what closes the loop the whole feature exists for: a child
      photographs a problem, and the tutor coaches THAT problem rather than
      generating one of its own.

      The read happens on-device — ExecuTorch on native, Tesseract with a
      TrOCR escalation for handwriting on web — so a photograph costs nothing
      per image and never leaves the device to be understood.
    */
    void (async () => {
      const images = staged.filter((a) => a.kind === 'image');
      const readings = await Promise.all(images.map((image) => readAttachment(image.uri)));
      const fromImages = readings.map((text, index) => `Source image ${index + 1} (${images[index]?.id}):\n${text || '[Unreadable — ask the learner to review or retake this page.]'}`);

      /*
        THE PHOTO REPLACES THE PROBLEM. It used to be guarded by `!problem`, so
        it only ever won on an empty session — and a session is almost never
        empty: it opens on a resumed problem or one the plan picked. A child
        photographing the next question therefore got coached on the PREVIOUS
        one, with their own worksheet on screen beside the wrong answer.

        The comment that guard carried was already the right rule — "the
        child's own work outranks anything the app would have picked" — it just
        described the opposite of what the code did. Something they have chosen
        to photograph, right now, is the most current statement of what they
        are stuck on, and it outranks whatever the session was holding.
      */

      /*
        SPEECH IS A TURN, and this is where it stopped being one.

        The turn was built from the photos' OCR and the typed text, and nothing
        else. A voice note carried a transcript — `transcribe()` produced one and
        `setAttachmentTranscript` stored it — and then the send path did not read
        it. So a child who answered out loud sent an EMPTY turn, and the tutor,
        handed nothing, asked its question again. Every part of the voice feature
        worked except the one line that puts it in front of the model.

        Awaited, not read optimistically. Transcription is deliberately deferred
        so the note appears in the tray the instant the child stops speaking, and
        the first Whisper run downloads a model — so on a fast send the field is
        still empty. Awaiting here is the same shape the photos already use, and
        it removes the race rather than narrowing it.
      */
      const spoken = await Promise.all(
        staged
          .filter((a) => a.kind === 'audio')
          .map(async (a) => a.transcript ?? (await transcribe(a.uri))),
      );
      const fromAudio = spoken.filter((t) => t.trim().length > 0);

      /*
        DOCUMENTS ARE HOMEWORK TOO.

        A pdf or a Word file was staged, carried and shown, and nothing ever
        read it — `handleSend` filtered `kind === 'image'`, so a child who
        attached the worksheet their teacher emailed got a generic reply. Same
        contract as the photos: read on device, first legible one becomes the
        session's problem, an unreadable one costs the reading and not the turn.
      */
      const documents = staged.filter((a) => a.kind === 'document');
      const readDocuments = await Promise.all(documents.map((d) => readDocumentAt(d.uri, d.mimeType)));
      const fromDocuments = readDocuments.map((text, index) => `Source document ${index + 1} (${documents[index]?.id}):\n${text || '[Unreadable or unsupported — ask the learner to review this document.]'}`);

      // Every source stays represented, including pages the recognizer could not read.
      const readWork = [...fromImages, ...fromDocuments].join('\n\n') || undefined;
      /*
        A board never becomes the problem. See `SendOptions.fromBoard` — the
        reading here is the child's answer to the question already on screen,
        and installing it as the question is how a session ends up coaching a
        child on their own arithmetic.
      */
      if (readWork !== undefined && !fromBoard) {
        // `true`: this came out of a recogniser. It rides to the coach so the
        // turn can say so — see `CoachTurnInput.problemIsReading` for why the
        // caveat cannot simply be written into the problem string.
        setProblem(readWork, true);
      }

      const parts = [
        ...fromDocuments.map((text, i) =>
          fromDocuments.length > 1 ? `Worksheet ${i + 1}:\n${text}` : text,
        ),
        /*
          NAMED, because the same string means two different things depending on
          where it came from. Off a camera it is the question; off the board it
          is the child's working, and a coach handed unlabelled arithmetic
          cannot tell whether it is being asked to solve it or to check it. The
          picture rides along either way, so the model reads the operators the
          recogniser's charset cannot carry.
        */
        ...fromImages.map((text, i) =>
          fromBoard
            ? `Here's my working on the whiteboard:\n${text}`
            : fromImages.length > 1
              ? `Problem ${i + 1}:\n${text}`
              : text,
        ),
        ...fromAudio,
        ...(trimmed ? [trimmed] : []),
      ];

      /*
        Into the transcript BEFORE clearing the tray, and carrying the
        attachments themselves — the bubble renders the photo the child sent,
        not the text that was read out of it. A thread that showed only the OCR
        result would be showing the app's reading of their homework rather than
        their homework.
      */
      /*
        Carrying the transcript we just awaited, not the copy captured before it
        existed. `staged` was read at the top of this function — for a voice note
        sent quickly that snapshot predates transcription, so the bubble would
        render a player with no words under it and a guardian reviewing the
        session would find a turn they cannot read. Doc 07's premise is that an
        adult can see what a child said to the model.
      */
      const spokenById = new Map(
        staged
          .filter((a) => a.kind === 'audio')
          .map((a, i) => [a.id, spoken[i] ?? ''] as const),
      );
      const said = staged.map((a) => {
        const text = spokenById.get(a.id);
        return text !== undefined && text.length > 0 && a.transcript === undefined
          ? { ...a, transcript: text }
          : a;
      });

      /*
        PERSISTED FIRST, so the local turn can adopt the SERVER's id.

        The id is not cosmetic: a queued upload finishes minutes later and has
        to say which attachment of which message it just filled in. A local
        `Date.now()` id means nothing to the other device, so the completion
        would have nowhere to land and the picture would stay pending forever.

        A failed write is not a blocked turn. `postMessage` returns null and the
        turn proceeds unsynced — a child on a dropped connection keeps working,
        and the next `hydrate` reconciles. Losing the sync is a smaller failure
        than refusing to let them answer.
      */
      const persisted =
        sessionId === null
          ? null
          : await postMessage({
              sessionId,
              role: 'learner',
              text: trimmed,
              attachments: said.map((a) => ({
                id: a.id,
                kind: a.kind,
                name: a.name,
                mimeType: a.mimeType,
                durationSec: a.durationSec,
                transcript: a.transcript,
              })),
            });

      say({ role: 'learner', text: trimmed, attachments: said, id: persisted?.id });

      /*
        Queued, not uploaded inline.

        The turn has already gone — the tutor is coaching from the OCR text, and
        the child is waiting on a reply, not on a file transfer. Uploading here
        would make a slow network delay the answer, and a dropped one lose the
        photo entirely. The queue outlives both the request and the process, so
        a failed transfer is retried later instead of costing the child their
        homework.
      */
      staged.forEach((item) =>
        enqueue({
          id: item.id,
          uri: item.uri,
          name: item.name,
          mimeType: item.mimeType,
          /*
            The real session, not the problem text. This passed
            `problem ?? 'session'` — the problem STRING used as a grouping key —
            while the field's own comment said it existed "so a drained upload
            can be attached to its turn". It never was, because nothing
            downstream could turn a maths question into a conversation.
          */
          sessionId: sessionId ?? '',
          messageId: persisted?.id,
          attachmentId: item.id,
        }),
      );

      // Cleared only after the turn is in the transcript, so a failed read
      // still leaves the photos somewhere rather than dropping them silently.
      staged.forEach((a) => removeAttachment(a.id));

      const turn = parts.join('\n\n');
      // The current provider contract accepts one photograph. The complete batch
      // remains in the text context; its source is unresolved and cannot be graded.
      const photographed = images[0];
      const photograph = photographed ? await photographForModel(photographed.uri) : null;
      void coach(turn, photograph ?? undefined);
      void recordAttempt(
        // The freshly-read work FIRST. `problem` is the value captured when this
        // render began, so it is by definition the previous question — putting
        // it first graded the child's new answer against their old problem.
        //
        // Except off the board, where the order inverts for the same reason:
        // the board holds the ANSWER, so the question is the one the session
        // already had and the reading is what gets graded against it.
        fromBoard ? (problem ?? '') : (readWork ?? problem ?? ''),
        fromBoard
          ? trimmed || readWork || fromAudio.join(' ')
          : trimmed || fromAudio.join(' '),
        hintDepth,
        readinessForTurn({
          problemIsReading: useCaptureStore.getState().problemIsReading,
          hasRecognizedInput: staged.some((a) => a.kind === 'image' || a.kind === 'document' || a.kind === 'audio'),
        }),
      );
    })();
  };

  /*
    A local URI, staged. Nothing is uploaded until the turn is sent — a child
    who attaches the wrong photo and removes it should never have put it on a
    server in the first place, which is doc 07's data-minimisation rule applied
    to the commonest mistake in the flow.
  */
  /** Monotonic within a session; only has to break a same-millisecond tie. */
  const stagedSeq = useRef(0);

  const stage = useCallback(
    (picked: { uri: string; name: string } | null, kind: 'image' | 'document', mimeType: string) => {
      if (!picked) return;
      addAttachment({
        /*
          A counter, not just the clock. Every camera shot is named
          `camera.jpg`, so two taken inside the same millisecond — which the
          in-session sheet makes easy, since it returns straight to the
          viewfinder — collided on `${Date.now()}-camera.jpg`. React logged
          "two children with the same key" and the tray dropped one of them.
        */
        id: `${Date.now()}-${(stagedSeq.current += 1)}-${picked.name}`,
        kind,
        uri: picked.uri,
        name: picked.name,
        mimeType,
      });
    },
    [addAttachment],
  );

  const handlePickImage = useCallback(() => {
    void pickNoteImage().then((picked) =>
      stage(picked && { uri: picked.uri, name: 'photo.jpg' }, 'image', 'image/jpeg'),
    );
  }, [stage]);

  const handlePickCamera = useCallback(() => {
    void pickCamera().then((picked) =>
      stage(picked && { uri: picked.uri, name: 'camera.jpg' }, 'image', 'image/jpeg'),
    );
  }, [stage]);

  /*
    Voice, through the recorder the editor already uses.

    Not a second recorder: `AudioRecorderSheet` is mounted at the app root and
    asked for a recording through `audio.store`, exactly as the note editor asks.
    Building a parallel one here would be the "never invent a second way"
    rule broken in the most expensive place — the mic is the affordance a child
    who cannot type quickly depends on.

    The result becomes an attachment like any other, so one send path carries
    words, photos and speech rather than three.
  */
  const requestRecording = useAudioStore((s) => s.request);
  // Live state so the composer can draw the take as it happens.
  const live = useAudioStore((s) => s.live);
  const stopRecording = useAudioStore((s) => s.stop);
  const resolveRecording = useAudioStore((s) => s.resolve);
  const enqueue = useUploadQueue((s) => s.enqueue);

  /*
    Set when the child ends a take with SEND rather than STOP, and cleared by
    the effect below once the note is actually in the tray.

    The send cannot fire where it is pressed. `stop()` resolves the recorder
    asynchronously and the attachment only exists after that resolution, so
    calling the send path immediately would read a tray that does not yet hold
    the note — and send an empty turn.
  */
  const sendOnStop = useRef(false);
  /*
    Carries the send OPTIONS as well as the id, because two different things now
    stage-then-send: a voice note, which is an ordinary turn, and the board,
    which is the learner's working and must not overwrite the problem. A bare id
    would have made the second indistinguishable from the first at the moment
    the effect fires.
  */
  const sendWhenStaged = useRef<{ id: string; fromBoard: boolean } | null>(null);

  /*
    An open recorder is the learner talking — the cue the backchannel nods
    hang off (ADR-113). Derived from the store's live take rather than from
    the buttons, so cancel, stop and send all clear it the same way.
  */
  const isRecording = live !== null && live !== undefined;
  useEffect(() => {
    setRecording(isRecording);
    return () => setRecording(false);
  }, [isRecording]);

  const handleStartRecording = useCallback(() => {
    void requestRecording().then((recording) => {
      if (!recording) return;
      const id = `${Date.now()}-voice`;
      if (sendOnStop.current) {
        sendOnStop.current = false;
        sendWhenStaged.current = { id, fromBoard: false };
      }
      addAttachment({
        id,
        kind: 'audio',
        uri: recording.uri,
        name: `Voice note (${Math.round(recording.duration)}s)`,
        mimeType: 'audio/m4a',
        durationSec: recording.duration,
      });

      /*
        Transcribed AFTER staging, not before.

        A child should see their note appear the instant they stop speaking;
        Whisper's first run downloads a model and takes seconds. Blocking the
        tray on it would make the app feel broken at the one moment the child is
        least sure it heard them. The bubble says "Writing this out…" until this
        lands.
      */
      void transcribe(recording.uri).then((text) => {
        if (text.length > 0) setAttachmentTranscript(id, text);
      });
    });
  }, [requestRecording, addAttachment, setAttachmentTranscript]);

  /*
    Fires the deferred send once the staged note is visible in `attachments`.
    Keyed on the tray rather than a timer: the only thing that makes the turn
    sendable is the note being IN it, so that is what this waits for.
  */
  useEffect(() => {
    const pending = sendWhenStaged.current;
    if (pending === null) return;
    if (!attachments.some((a) => a.id === pending.id)) return;
    sendWhenStaged.current = null;
    /*
      The spoken question rides with the board it is about. A child in the
      headset saying "is this right?" means the thing they just drew, and a
      transcript sent as its own turn arrives with no subject.
    */
    const spoken = spokenWithBoard.current;
    spokenWithBoard.current = '';
    handleSend(spoken, { fromBoard: pending.fromBoard });
  });

  const handlePickDocument = useCallback(() => {
    void pickFile().then((picked) => stage(picked, 'document', 'application/octet-stream'));
  }, [stage]);

  /*
    THE BOARD, HANDED TO THE TUTOR.

    It becomes an ATTACHMENT and takes the road a photograph already takes: the
    reading is on-device, the picture itself rides to the model so the operators
    survive, the turn lands in the transcript a guardian can review, and the
    upload queue carries the file. Nothing here is a second pipeline — the whole
    handler is "make the paper into an image and stage it", and the effect above
    sends it once it is in the tray.

    `asking` is not a spinner for the network. It covers the window between the
    press and the attachment appearing — an export, an OCR pass and a re-encode,
    which on a mid-range phone is long enough for a child to press again and
    send their board twice.
  */
  const [asking, setAsking] = useState(false);

  /*
    THE DOOR INTO THE SPATIAL BOARD.

    `push`, not `replace`: this screen stays mounted underneath with its pane
    state, its composer draft and its session, so coming back is a pop rather
    than a restore. `beginEntry` is what stops a second press opening a second
    scene while the first one is still loading its renderer.
  */
  const xrEntering = useXrSession((s) => s.entering);
  const beginXrEntry = useXrSession((s) => s.beginEntry);
  const pendingXrAsk = useXrSession((s) => s.pendingAsk);
  const takeXrAsk = useXrSession((s) => s.takeAsk);
  const pendingXrSay = useXrSession((s) => s.pendingSay);
  const takeXrSay = useXrSession((s) => s.takeSay);
  /* What the child said in the headset, waiting for the board to finish
     staging. A ref because the armed send reads it and must not re-run. */
  const spokenWithBoard = useRef('');

  const handleOpenXr = useCallback(() => {
    if (xrEntering) return;
    beginXrEntry();
    router.push('/tutor-xr');
  }, [beginXrEntry, router, xrEntering]);

  const sendXrSpeech = useRef(handleSend);
  useLayoutEffect(() => { sendXrSpeech.current = handleSend; });

  const [boardOpen, setBoardOpen] = useState(false);
  const handleAskBoard = useCallback(
    (png: string | null) => {
      // `null` is an empty board. `Whiteboard` has already said so in words;
      // saying it twice, or sending blank paper, would both be worse.
      if (png === null || asking) return;
      /*
        The four-image cap is the store's, and it drops silently past it — so a
        child who has already staged four photos would press ask, watch nothing
        happen, and leave a pending send armed against an attachment that never
        arrives. Checked here rather than trusted, and the tray is the way out
        the child already has.
      */
      if (countImages(attachments) >= MAX_TUTOR_IMAGES) return;
      setAsking(true);
      void boardImageUri(png)
        .then((uri) => {
          if (uri === null) throw new Error('Board image unavailable');
          const id = `${Date.now()}-${(stagedSeq.current += 1)}-board.png`;
          sendWhenStaged.current = { id, fromBoard: true };
          addAttachment({
            id,
            kind: 'image',
            uri,
            // Named, because this is what the tray, the bubble and a reviewing
            // guardian all label it. "camera.jpg" would be a lie about where a
            // child's working came from.
            name: 'Whiteboard',
            mimeType: 'image/png',
          });
        })
        .catch(() => {
          // Keep the spoken question usable if saving its board image fails.
          const said = spokenWithBoard.current;
          spokenWithBoard.current = '';
          if (said) sendXrSpeech.current(said);
        })
        .finally(() => setAsking(false));
    },
    [asking, attachments, addAttachment],
  );

  /*
    A BOARD ASKED FOR IN THE HEADSET TAKES THIS SCREEN'S ONE PATH.

    The spatial rail can export a PNG but must not stage it: the cap on images,
    the attachment id and the armed send all live in `handleAskBoard`, and a
    second copy of them would be a second rule about what a child may send.
    Claiming it clears it, so a re-render cannot send the same board twice.
  */
  useEffect(() => {
    if (pendingXrAsk === null && pendingXrSay === null) return;
    // Claim the pair in one effect before asynchronous image staging. Separate
    // effects could send speech first, then submit a second, silent board turn.
    if (asking) return;
    if (pendingXrAsk !== null && countImages(attachments) >= MAX_TUTOR_IMAGES) return;
    const said = takeXrSay();
    const png = takeXrAsk();
    if (png !== null) {
      spokenWithBoard.current = said ?? '';
      handleAskBoard(png);
    } else if (said !== null) {
      sendXrSpeech.current(said);
    }
  }, [asking, attachments, handleAskBoard, pendingXrAsk, pendingXrSay, takeXrAsk, takeXrSay]);

  const presentWorksheetQuestion = useCallback((view: HomeworkSubmissionView) => {
    const nextQuestion = view.questions[view.currentIndex];
    const nextPrompt = currentPrompt(view);
    if (!nextQuestion || nextPrompt === null) return;
    audioQueue.stop();
    startedProblem.current = 'true:' + nextPrompt;
    setProblem(nextPrompt, true, { questionId: nextQuestion.questionId, revision: nextQuestion.currentRevision });
    // The new question needs its own visible turn AND its own coach request:
    // an effect gated on first-session opening must not swallow question 2.
    useTutorStore.getState().start(nextPrompt, true);
    void useTutorStore.getState().coach(
      'Please help me begin this question, one step at a time. Ask what I have tried, without giving the answer.',
    );
  }, [setProblem]);

  /*
    Another device moved the cursor, so this one's 409 or hydrate brought the
    server's position back. Wait for an in-flight turn to settle, then move to
    the server's question. Matching prompts prevent a refreshed outcome from
    restarting the current question.
  */
  /*
    The device's worksheet rolled over: a finished sheet gave way to a newer
    assignment, but the capture store still holds the finished sheet's last
    question. Present the new sheet's question, or clear the leftover so an
    all-marked assignment shows its all-done state. Only a confirmed server
    copy rolls the screen over, and never mid-turn.
  */
  useEffect(() => {
    if (!worksheet || worksheetOwner !== learnerId || worksheetSync !== 'confirmed') return;
    if (!isLeftoverWorksheetProblem(worksheet, problem, problemIsReading, problemEvidence)) return;
    if (state.kind === 'thinking') return;
    if (worksheetPrompt !== null) presentWorksheetQuestion(worksheet);
    else setProblem(null);
  }, [worksheet, worksheetOwner, learnerId, worksheetSync, problem, problemIsReading, problemEvidence, worksheetPrompt, state.kind, presentWorksheetQuestion, setProblem]);

  const wasAllPriorDone = useRef(false);
  useEffect(() => {
    const reopenedPriorWork = wasAllPriorDone.current && !allPriorDone;
    wasAllPriorDone.current = allPriorDone;
    // Unticking a prestart sheet must reopen the tutor even when the current
    // problem text is unchanged; the earlier all-done state ended its session.
    if (reopenedPriorWork && worksheet && worksheetOwner === learnerId && worksheetPrompt !== null &&
      (!problem || (problemIsReading && questionIndexForPrompt(worksheet, problem) >= 0))) {
      presentWorksheetQuestion(worksheet);
      return;
    }
    if (!worksheet || worksheetOwner !== learnerId || !problemIsReading || worksheetPrompt === null) return;
    if (worksheetPrompt.trim() === problem?.trim()) return;
    if (questionIndexForPrompt(worksheet, problem) < 0) return;
    if (state.kind === 'thinking') return;
    presentWorksheetQuestion(worksheet);
  }, [worksheet, worksheetOwner, learnerId, problemIsReading, worksheetPrompt, problem, state.kind, allPriorDone, presentWorksheetQuestion]);

  // Keep worksheet hooks above every opening-state return so resume cannot
  // change the hook order when a problem becomes available.
  const activeSubmissionId = activeWorksheet?.submissionId;
  const linkedSessionId = activeWorksheet?.tutorSessionId;
  useEffect(() => {
    if (activeSubmissionId && sessionId && linkedSessionId !== sessionId) void linkWorksheetSession(sessionId);
  }, [activeSubmissionId, sessionId, linkedSessionId, linkWorksheetSession]);

  /*
    NO PROBLEM IS STILL A PLACE.

    This was a centred sentence — "No problem selected." — on an otherwise blank
    page with no heading, no chrome and nothing to press, on the one surface in
    the product that belongs to a child. learner.tutor's contract calls that
    shape out directly: "never a blank chat", with snap_next → learner.capture
    and end_session → learner.home as the two ways on. `TutorOpening` renders
    those, and separates the three reasons there is nothing here.
  */
  if (allPriorDone) {
    return <View className="flex-1 gap-stack bg-surface p-inset">
      <Text variant="title">{ageBand === 'young' ? 'These problems are marked done' : 'All problems were already done'}</Text>
      <Text variant="body">{ageBand === 'young'
        ? 'Ask your grown-up if you want to try one.'
        : ageBand === 'child'
          ? 'All problems were marked already done. Your grown-up can change a mark.'
          : 'All problems are marked already done. A parent can review the marks if you still need to work on one.'}</Text>
      <Button {...buttonLook()} title="Go home" onPress={() => router.replace('/')} />
    </View>;
  }
  if (problem == null) {
    const onHome = () => router.replace('/');
    const onSnap = () => router.push('/capture');
    if (nextProblem === 'error') {
      return (
        <TutorOpening
          phase="error"
          ageBand={ageBand}
          onHome={onHome}
          onSnap={onSnap}
          onRetry={requestNextProblem}
        />
      );
    }
    if (nextProblem === 'loading' || nextProblem === 'idle') {
      return <TutorOpening phase="loading" ageBand={ageBand} onHome={onHome} />;
    }
    return <TutorOpening phase="empty" ageBand={ageBand} onHome={onHome} onSnap={onSnap} />;
  }

  /*
    ONE WORKBENCH, PLACED IN ONE OF TWO WAYS. The pane and the sheet are the
    same element, and a window cannot be both widths at once — so there is never
    a second board mounted, never a second autosave timer, and never two
    restores of the same snapshot racing to be written back.

    The sheet is the one that closes itself. A press that produced nothing —
    an empty board answers `null` — must leave the paper on screen, because the
    board has just told the child to write on it.
  */
  const workbench = (
    <TutorWorkbench
      problem={problem}
      messages={messages}
      ageBand={ageBand}
      sessionId={sessionId}
      onAsk={(png) => {
        handleAskBoard(png);
        if (png !== null) setBoardOpen(false);
      }}
      asking={asking}
    />
  );

  /*
    A FAILURE IS NEVER DRAWN BESIDE A TUTOR WHO HAS NOT ARRIVED.

    `retry` draws "I couldn't reach Natalie just then" and a Try again button.
    On a cold entry the first turn can fail while the stage beside it is still
    drawing "Natalie's getting ready…" — two panes telling the child opposite
    things about the same person, and asking them to retry something before
    anything has visibly happened.

    So the failure waits for her: until the stage reports `live` or
    `settled-2d` (`presenceLive`), the surface stays on `presence`. Nothing is
    lost or suppressed — the moment she lands, the retry appears with the
    button, and the state itself was never changed.
  */
  const stageState = state.kind === 'retry' && !presenceLive ? PRESENCE_STATE : state;

  const moveToNextWorksheetQuestion = () => {
    if (!activeWorksheet || !learnerId || state.kind === 'thinking' || activeWorksheet.status === 'complete') return;
    if (useWorksheetStore.getState().status === 'syncing') return;
    const tutor = useTutorStore.getState();
    // Turns since this question's own bubble; earlier questions' turns are theirs.
    let bubble = -1;
    tutor.messages.forEach((m, i) => {
      if (m.id.startsWith('problem-') && m.text.trim() === worksheetPrompt?.trim()) bubble = i;
    });
    const learnerTurns = tutor.messages.slice(bubble + 1).filter((m) => m.role === 'learner').length;
    // Read before `start` resets the hint ladder for the next question.
    const hintsUsed = tutor.hintDepth;
    const outcome = outcomeForAdvance({
      learnerTurns,
      hintDepth: hintsUsed,
      evaluatedCorrect: tutor.lastOutcome === 'correct',
    });
    // The local cursor moves before the request leaves; the server's answer
    // lands in the store as confirmed, reconciled or still pending.
    void useWorksheetStore.getState().advance({ outcome, attempts: learnerTurns, hintsUsed, misconceptionTags: [] });
    const advanced = useWorksheetStore.getState().current;
    if (!advanced || advanced.status === 'complete' || advanced.currentQuestionId === activeWorksheet.currentQuestionId) return;
    presentWorksheetQuestion(advanced);
  };

  return (
    <>
    <TutorStage
      state={stageState}
      /*
        THE DOOR INTO THE SPATIAL BOARD, drawn in her alcove — the stage decides
        whether that means her rail or her pane, because only it knows whether
        the pane is open. It is absent entirely on a device that cannot open one.
      */
      detailActions={
        <View className="flex-row flex-wrap items-center gap-element">
          {progressWorksheet ? (
            <View className="flex-row flex-wrap items-center gap-element">
              <Text variant="caption" tone="muted">
                Question {progressWorksheet.currentIndex + 1} of {progressWorksheet.questions.length}
              </Text>
              <View className="flex-row flex-wrap gap-element" aria-label="Worksheet progress">
                {progressWorksheet.questions.map((question, index) => <Text
                  key={question.questionId}
                  variant="caption"
                  tone="muted"
                  aria-label={`Problem ${question.sourceNumber ?? index + 1}, page ${question.sourcePage}${question.priorWork === 'complete' ? ', already done before upload' : index === progressWorksheet.currentIndex ? progressWorksheet.status === 'complete' ? ', last worked problem' : ', current problem' : ''}`}
                  className={question.priorWork === 'complete' ? 'line-through' : undefined}
                >{question.priorWork === 'complete' ? '✓ ' : ''}{question.sourceNumber ?? index + 1}</Text>)}
              </View>
              {progressWorksheet.status === 'complete' ? (
                <Text variant="caption" tone="muted">Worksheet finished</Text>
              ) : nextWorksheetQuestion ? (
                <Button
                  {...buttonLook({ variant: 'outline', size: 'sm', disabled: state.kind === 'thinking' || worksheetSync === 'syncing' })}
                  title="Next question"
                  aria-label={`Move to problem ${nextWorksheetQuestion.sourceNumber ?? nextWorksheetIndex + 1}, page ${nextWorksheetQuestion.sourcePage}`}
                  disabled={state.kind === 'thinking' || worksheetSync === 'syncing'}
                  onPress={moveToNextWorksheetQuestion}
                />
              ) : (
                <Button
                  {...buttonLook({ variant: 'outline', size: 'sm', disabled: state.kind === 'thinking' || worksheetSync === 'syncing' })}
                  title="Finish worksheet"
                  aria-label="Finish this worksheet"
                  disabled={state.kind === 'thinking' || worksheetSync === 'syncing'}
                  onPress={moveToNextWorksheetQuestion}
                />
              )}
              {worksheetSync === 'pending' ? (
                <Text variant="caption" tone="muted">Saved on this device. It syncs when you are back online.</Text>
              ) : worksheetSync === 'reconciled' ? (
                <Text variant="caption" tone="muted">Picked up where your other device left off.</Text>
              ) : worksheetSync === 'error' ? (
                <Text variant="caption" tone="muted">Not saved yet. Your place is kept on this device.</Text>
              ) : null}
            </View>
          ) : null}
          <XrBoardButton
            size={buttonSizeForBand(ageBand)}
            entering={xrEntering}
            available={canOpenSpatialBoard()}
            onPress={handleOpenXr}
          />
        </View>
      }
      /*
        The header names the SESSION now that the rail names the tutor (doc 23
        §2). It carried "Natalie" only because the avatar was missing and
        something had to say who this was; with her drawn in every state that
        left the session itself unnamed on every screen. `skillTitle` is
        inferred from the problem, so it is empty until the first turn lands.
      */
      title={skillTitle.length > 0 ? skillTitle : 'Your homework'}
      tutorName="Natalie"
      childName="there"
      tutorPresence={resolvedTutorPresence}
      onTutorPresenceChange={setTutorPresence}
      /*
        Hiding her returns a Reduce Motion learner to her VOICE, not to a small
        animated face — spec §1 rule 2 says that band never gets `visible`, and
        it must not get one back through the reveal control either.
      */
      collapsedPresence={reducedMotion ? 'audio-only' : 'compact'}
      presenceAssurance={presenceAssurance}
      avatar={
        <TutorAvatar
          tutorPresence={resolvedTutorPresence}
          isSpeaking={state.kind === 'speaking'}
          phase={state.kind === 'thinking' ? 'thinking' : state.kind === 'listening' ? 'listening' : undefined}
          tone={currentTone}
          ageBand={ageBand}
        />
      }
      /*
        THE SECOND PANE, finally supplied. `TutorStage` only splits when a
        canvas exists, so this is deliberately undefined until the learner has a
        problem or a photo — an empty right-hand pane is worse than no split.
      */
      /*
        THE WORK IN THE TURN, WHERE THERE IS NO COLUMN FOR IT. Unchanged
        behaviour at phone and `medium` width: the problem and the photos of it
        ride inside the turn that raised them, which is
        `docs/design/tutor-session-thread-first.md`.

        Undefined at pane width because the workbench carries the question
        itself there, and passing both would draw it twice in the same column.
      */
      canvas={
        !workPane && hasWorkToShow(problem, messages) ? (
          <TutorWorkCanvas problem={problem} messages={messages} />
        ) : undefined
      }
      /*
        THE SECOND PANE, and it is now a workbench rather than a display. The
        problem and the photo of it still sit at the top of it — that is
        `TutorWorkbench`'s first half, unchanged — and under them is the paper
        the learner works on. `TutorStage` puts this in the middle column and
        never inside a turn, because a drawing surface in a message bubble is
        paper nobody can write on.

        `canvas` is left undefined on purpose: everything it used to carry is
        inside the workbench now, and passing both would draw the problem twice
        in the same column.
      */
      board={workPane ? workbench : undefined}
      /*
        AND THE SAME BOARD WHERE THERE IS NO COLUMN FOR IT. ADR-107's first
        amendment exempts this screen from the pane ban on the condition that
        nothing is reachable in a pane that is not reachable without one, so the
        composer offers the board exactly where the pane does not exist. Omitted
        at pane width rather than duplicated: two ways into a surface the
        learner is already looking at is one way too many.
      */
      onPickDraw={workPane ? undefined : () => setBoardOpen(true)}
      captionsEnabled
      buttonSize={buttonSizeForBand(ageBand)}
      onBack={router.back}
      onSend={(message) => {
        // The learner's turn just ended: the cue the body turns on (ADR-113).
        markTurnSent();
        handleSend(message);
      }}
      onDraftChange={() => noteKeystroke()}
      onRetry={() => void coach('')}
      /*
        `replace`, not `push`: the expired session is not a place to come back
        to with the back button — signing in lands the learner on their own
        surface and the store resumes the conversation from the server.
      */
      onSignIn={() => router.replace('/login')}
      messages={messages}
      attachments={attachments}
      onRemoveAttachment={removeAttachment}
      /*
        Camera stays absent deliberately — the composer hides a control whose
        handler is missing, so an unwired affordance is invisible rather than
        dead. A child who taps something and gets nothing learns the app is
        broken. Photos, files and voice are wired.
      */
      onPickCamera={handlePickCamera}
      onPickImage={handlePickImage}
      onPickDocument={handlePickDocument}
      onStartRecording={handleStartRecording}
      recording={live ?? undefined}
      /* Discard settles the promise as cancelled, so the take is dropped and
         the composer returns to its normal row. */
      onCancelRecording={() => resolveRecording(null)}
      /* Stop: end the take and let the recorder's own `onstop` resolve with the
         file, rather than racing it here. The note lands in the tray with a
         player, so the child hears it before deciding. */
      onStopRecording={() => stopRecording?.()}
      /* Send: the same stop, plus a flag the effect above acts on once the note
         is staged. One press for a child who does not want to check. */
      onSendRecording={() => {
        sendOnStop.current = true;
        stopRecording?.();
      }}
    />
    {/*
      MOUNTED ONLY WHERE THERE IS NO PANE. Not hidden — absent: the sheet holds
      a live drawing engine, and keeping a second one mounted behind a pane that
      already shows the first would run two canvases, two autosave timers and
      two copies of the same restored snapshot racing each other to write it.

      It shares nothing with the pane's board on purpose. A window cannot be
      both widths at once, so only one of the two exists at a time and they both
      read and write the same stored snapshot — which is what makes a learner
      who unfolds the device mid-working find their working still there.
    */}
    {workPane ? null : (
      <WhiteboardSheet
        open={boardOpen}
        onClose={() => setBoardOpen(false)}
        title={skillTitle.length > 0 ? skillTitle : 'Your board'}
      >
        {workbench}
      </WhiteboardSheet>
    )}
    </>
  );
}
