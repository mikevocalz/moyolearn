/**
 * Moyo's Rive lesson, for the inside of a room panel: the question itself, and
 * its animated loading state on its own.
 *
 * The panel around it (`RoomPanel`) moves and resizes, so the rays are mapped
 * through the art's measured world matrix rather than from a slot. Nothing here
 * has a grip, a backing card or a place in the room.
 *
 * SOT: packages/ui/xr/question-chrome-layout.ts · probes/rive-panel/rive-question/scene.rml ·
 *      packages/app/features/tutor/xr-room/LessonPanel.native.tsx
 * SOT-KEYWORDS: xr rive learning question lesson art loader preloader panel content input world matrix
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { ViroMaterials, ViroNode, ViroQuad, ViroRivePanel, ViroText, ViroUI } from '@reactvision/react-viro';
import type { RiveCanvasOptions, RivePanel } from 'nitro-canvas-in-Vision';
import { usePanelNodeWorld } from '@acme/app/features/tutor/xr-room/RoomPanel.native.tsx';
import { useInstanceStore, useReducedMotion, useStore } from '@acme/ui';
import {
  bindQuestionChrome,
  QUESTION_ARTBOARD,
  QUESTION_CONTENT_BAND,
  QUESTION_CONTENT_RECT_PANEL,
  QUESTION_PANEL_HEIGHT_M,
  QUESTION_PANEL_WIDTH_M,
  questionArtboardCenter,
  type QuestionChromeBinding,
  type QuestionChromeHandlers,
  type QuestionChromePresentation,
  type XrLearningQuestion,
} from '@acme/ui/xr';
import type {
  TutorXrLessonArt,
  TutorXrLessonArtProps,
  TutorXrLoaderArtProps,
} from '@acme/app/features/tutor/tutor-xr-screen.types.ts';
import { questionPresentationOf } from './xr-question-present';

const noop = () => {};
const SILENT: QuestionChromeHandlers = {
  onSelectChoice: noop, onToggleChoice: noop, onSubmit: noop, onNext: noop, onHint: noop,
  onVoice: noop, onBoard: noop, onRetry: noop, onSkip: noop,
};
const BACKING = 'moyoLessonBacking';
const LOADER = 'moyoRoomLoader';
/* The artboard's `Loader` node: the rings, their ticks and the label under them. */
const LOADER_BAND = { x: 200, y: 285, w: 440, h: 265 } as const;
/* Stands in until the art's place in the room is measured; input is shut then. */
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const contentCentre = questionArtboardCenter(QUESTION_CONTENT_BAND);

ViroMaterials.createMaterials({
  /* The art is authored on navy and has a clear window in it; without this the
     room shows through the question. */
  [BACKING]: { diffuseColor: '#0a1524', lightingModel: 'Constant' },
});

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

  function Lesson(props: TutorXrLessonArtProps) {
    const { page, pages, question, skill, status, enabled, busy, hasMarks, listening, onPage } = props;
    const fit = Math.min(props.width / QUESTION_PANEL_WIDTH_M, props.height / QUESTION_PANEL_HEIGHT_M);
    const scale = useMemo<[number, number, number]>(() => [fit, fit, 1], [fit]);
    const { node, refresh, world } = usePanelNodeWorld(true, { scale });
    const presentation = useMemo<QuestionChromePresentation>(() => ({
      ...presentationFor(skill, question, status),
      answerValid: hasMarks && !busy, disabled: !enabled, submitting: busy, reducedMotion: true,
      progressLabel: `Page ${page + 1} / ${pages.length}`, submitLabel: 'ASK BOARD',
      continueLabel: 'NEXT PAGE', skipLabel: 'PREVIOUS', listenLabel: listening ? 'SEND' : 'LISTEN',
    }), [skill, question, status, hasMarks, busy, enabled, page, pages.length, listening]);
    const turn = (by: number) => onPage((page + by + pages.length) % pages.length);
    const onRuntimeReady = useQuestionChrome(presentation, {
      ...SILENT,
      onSubmit: () => { if (!busy && hasMarks) props.onSubmit(); },
      onHint: () => { if (!busy) props.onHint(); },
      onVoice: props.onVoice, onRetry: props.onVoice, onBoard: props.onBoard,
      onNext: () => turn(1), onSkip: () => turn(-1),
    });
    return (
      <ViroNode ref={node} scale={scale} onTransformUpdate={refresh}>
        {/* A millimetre behind, so it never meets the art's own ray surface. */}
        <ViroQuad position={[0, 0, -0.001]} width={QUESTION_PANEL_WIDTH_M} height={QUESTION_PANEL_HEIGHT_M}
          materials={[BACKING]} ignoreEventHandling />
        <ViroRivePanel source={source} width={QUESTION_PANEL_WIDTH_M} height={QUESTION_PANEL_HEIGHT_M} position={[0, 0, 0]}
          /* 2× the artboard, so the header's small labels survive the optics. */
          resolution={{ width: 2560, height: 1600 }}
          input={{ panelWorld: world ?? IDENTITY, enabled: enabled && !!world }}
          onRuntimeReady={onRuntimeReady} onError={props.onError} />
        {/* In front of the art: on its plane the two would z-fight. */}
        <ViroText position={[contentCentre[0], contentCentre[1], 0.002]} text={pages[page] ?? ''}
          width={(QUESTION_CONTENT_RECT_PANEL.width - 0.06) / 0.25} height={(QUESTION_CONTENT_RECT_PANEL.height - 0.06) / 0.25}
          scale={[0.25, 0.25, 0.25]} maxLines={12} textClipMode="ClipToBounds" ignoreEventHandling
          style={{ fontSize: 22, color: '#e9f4fa', textAlign: 'left', textAlignVertical: 'top' }} />
      </ViroNode>
    );
  }

  function Loader({ height }: TutorXrLoaderArtProps) {
    const reducedMotion = useReducedMotion();
    const local = useInstanceStore(() => ({ drawn: false }));
    const drawn = useStore(local, (state) => state.drawn);
    const presentation = useMemo<QuestionChromePresentation>(
      () => ({ ...presentationFor('', '', ''), phase: 0, loading: true, disabled: true, reducedMotion }),
      [reducedMotion],
    );
    const bind = useQuestionChrome(presentation, SILENT);
    const { x, y, w, h } = LOADER_BAND;
    return (
      <>
        {/* The whole artboard plays out of sight, and only the loader's part of
            its texture is shown: its lesson keys have nothing to do yet. */}
        <ViroNode visible={false} ignoreEventHandling>
          <ViroRivePanel source={source} width={0.1} height={0.0625} position={[0, 0, 0]} materialName={LOADER}
            resolution={QUESTION_ARTBOARD}
            onRuntimeReady={(runtime) => { bind(runtime); local.setState({ drawn: true }); }} />
        </ViroNode>
        {drawn ? (
          <ViroQuad width={(height * w) / h} height={height} materials={[LOADER]} renderingOrder={ViroUI.ORDER.highlight} ignoreEventHandling
            uvCoordinates={[x / QUESTION_ARTBOARD.width, y / QUESTION_ARTBOARD.height,
              (x + w) / QUESTION_ARTBOARD.width, (y + h) / QUESTION_ARTBOARD.height]} />
        ) : null}
      </>
    );
  }

  return { Lesson, Loader };
}
