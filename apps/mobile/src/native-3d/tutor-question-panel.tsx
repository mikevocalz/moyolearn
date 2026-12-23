/**
 * Moyo's Rive loader, for the tutor room: whole while the room opens, and its
 * rings alone in the lesson panel while Natalie thinks.
 *
 * It plays inside `moyo_learning_question.riv`, so the whole artboard runs out
 * of sight and only that part of its texture is shown. The question itself is
 * set by `LessonPanel`: in a tutor conversation the artboard has no choices to
 * draw, only its frame and labels.
 *
 * SOT: probes/rive-panel/rive-question/scene.rml ·
 *      packages/app/features/tutor/xr-room/LessonPanel.native.tsx · RoomGate.native.tsx
 * SOT-KEYWORDS: xr rive loader preloader rings thinking lesson texture crop
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { ViroNode, ViroQuad, ViroRivePanel, ViroUI } from '@reactvision/react-viro';
import type { RiveCanvasOptions, RivePanel } from 'nitro-canvas-in-Vision';
import { useInstanceStore, useReducedMotion, useStore } from '@acme/ui';
import {
  bindQuestionChrome,
  QUESTION_ARTBOARD,
  type QuestionChromeBinding,
  type QuestionChromeHandlers,
  type QuestionChromePresentation,
  type XrLearningQuestion,
} from '@acme/ui/xr';
import type {
  TutorXrLessonArt,
  TutorXrLoaderArtProps,
} from '@acme/app/features/tutor/tutor-xr-screen.types.ts';
import { questionPresentationOf } from './xr-question-present';

const noop = () => {};
const SILENT: QuestionChromeHandlers = {
  onSelectChoice: noop, onToggleChoice: noop, onSubmit: noop, onNext: noop, onHint: noop,
  onVoice: noop, onBoard: noop, onRetry: noop, onSkip: noop,
};
/**
 * What of the artboard's `Loader` node to show: the rings, their ticks and the
 * label under them, or the rings and ticks. Each has a material of its own, so
 * one still on screen never loses its texture to the other.
 */
const PART = {
  whole: { material: 'moyoRoomLoader', x: 200, y: 285, w: 440, h: 265 },
  rings: { material: 'moyoRoomRings', x: 306, y: 296, w: 228, h: 228 },
} as const;

/* The real tutor problem is conversational. Never seed fixture questions,
   answer keys or a fabricated graded result into a learner's session. */
const presentationFor = (skill: string, prompt: string, status: string): QuestionChromePresentation => {
  const question: XrLearningQuestion = {
    id: 'current-tutor-problem', subject: 'other', subjectLabel: 'Your lesson',
    skillLabel: skill, uiLocale: 'en', questionLocale: 'und', textDirection: 'auto',
    prompt, content: [], interaction: 'tutor-conversation',
    source: 'tutor', evaluation: { kind: 'coach-review' },
  };
  return questionPresentationOf(question, {
    phase: 'idle', answer: { kind: 'none' }, feedback: null, hintVisible: false,
    generatedHint: null, hintBusy: false, grabbed: false, status,
  });
};

export async function loadTutorLessonArt(): Promise<TutorXrLessonArt> {
  // Metro requires a static asset reference.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asset = Asset.fromModule(require('../../assets/rive/moyo_learning_question.riv'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('The lesson could not be loaded');
  const bytes = await new File(asset.localUri).arrayBuffer();
  const source: RiveCanvasOptions = { rivBytes: bytes, artboard: 'LearningQuestion', stateMachine: 'QuestionFlow', fit: 'contain' };

  /** One binding per runtime; the newest snapshot and handlers reach it by ref. */
  function useQuestionChrome(presentation: QuestionChromePresentation, handlers: QuestionChromeHandlers) {
    const binding = useRef<QuestionChromeBinding | null>(null);
    const latest = useRef({ presentation, handlers });
    useLayoutEffect(() => { latest.current = { presentation, handlers }; });
    useEffect(() => { binding.current?.push(presentation); }, [presentation]);
    useEffect(() => () => { binding.current?.dispose(); binding.current = null; }, []);
    return useMemo(() => (runtime: RivePanel) => {
      const call = (name: keyof QuestionChromeHandlers) => (index?: number) => latest.current.handlers[name](index ?? 0);
      binding.current?.dispose();
      binding.current = bindQuestionChrome(runtime, {
        onSelectChoice: call('onSelectChoice'), onToggleChoice: call('onToggleChoice'), onSubmit: call('onSubmit'),
        onNext: call('onNext'), onHint: call('onHint'), onVoice: call('onVoice'), onBoard: call('onBoard'),
        onRetry: call('onRetry'), onSkip: call('onSkip'),
      });
      binding.current.push(latest.current.presentation);
    }, []);
  }

  function Loader({ height, part = 'whole' }: TutorXrLoaderArtProps) {
    const reducedMotion = useReducedMotion();
    const local = useInstanceStore(() => ({ drawn: false }));
    const drawn = useStore(local, (state) => state.drawn);
    const presentation = useMemo<QuestionChromePresentation>(
      () => ({ ...presentationFor('', '', ''), phase: 0, loading: true, disabled: true, reducedMotion }),
      [reducedMotion],
    );
    const bind = useQuestionChrome(presentation, SILENT);
    const { material, x, y, w, h } = PART[part];
    return (
      <>
        {/* The whole artboard plays out of sight, and only the loader's part of
            its texture is shown: its lesson keys have nothing to do yet. */}
        <ViroNode visible={false} ignoreEventHandling>
          <ViroRivePanel source={source} width={0.1} height={0.0625} position={[0, 0, 0]} materialName={material}
            resolution={QUESTION_ARTBOARD}
            onRuntimeReady={(runtime) => { bind(runtime); local.setState({ drawn: true }); }} />
        </ViroNode>
        {drawn ? (
          <ViroQuad width={(height * w) / h} height={height} materials={[material]} renderingOrder={ViroUI.ORDER.highlight} ignoreEventHandling
            uvCoordinates={[x / QUESTION_ARTBOARD.width, y / QUESTION_ARTBOARD.height,
              (x + w) / QUESTION_ARTBOARD.width, (y + h) / QUESTION_ARTBOARD.height]} />
        ) : null}
      </>
    );
  }

  return { Loader };
}
