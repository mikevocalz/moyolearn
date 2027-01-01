'use client';
// Mobbin: https://mobbin.com/screens/9c8e39a1-23fe-4f31-8d45-cda3c44e3ccc (Google photo homework entry and camera prompt) · https://mobbin.com/screens/2c66cb2e-4d24-4048-a31f-e096aebc990a (Quizlet numbered study sequence) · https://mobbin.com/screens/eb2dfe9f-185e-4fdc-887c-611714a660bc (Brilliant problem focus and accessible progression).
// Review the detected QUESTIONS, not merely a page-sized OCR textarea.
// Corrections stay learner-authored. Nothing here authorizes grading.
import { useInstanceStore, useStore, Image, buttonLook } from '../../components';
import { Button } from '@nyc-tron/ui/components/Button';
import { Dialog } from '@nyc-tron/ui/components/overlays/Dialog';
import { Textarea } from '@nyc-tron/ui/components/forms/Textarea';
import { Field } from '@nyc-tron/ui/components/forms/Field';
import { Text, ScrollView, View } from '@acme/ui/html';
import {
  extractWorksheetQuestions,
  MAX_WORKSHEET_QUESTIONS,
  type WorksheetQuestion,
} from './worksheet-questions.ts';
import type { CapturePage } from './types.ts';
import { buttonSizeForBand, type AgeBand } from './age-band.ts';
import { PriorWorkMark } from '../homework/prior-work-mark';

interface ReviewState {
  questions: WorksheetQuestion[];
  instructions: string;
  warning: string | null;
  editId: string | null;
  editText: string;
  removeId: string | null;
}

export interface WorksheetReviewProps {
  text: string;
  pages: readonly CapturePage[];
  subject: string;
  ageBand: AgeBand;
  allowPriorWork?: boolean;
  onBack: () => void;
  onConfirm: (questions: WorksheetQuestion[], instructions: string) => void;
}

export function WorksheetReview({
  text,
  pages,
  subject,
  ageBand,
  allowPriorWork = false,
  onBack,
  onConfirm,
}: WorksheetReviewProps) {
  // Mounted only for this capture's review stage; the state survives opening
  // and closing its correction dialog, not another learner or upload.
  const store = useInstanceStore<ReviewState>(() => {
    const extraction = extractWorksheetQuestions(text);
    return {
      ...extraction,
      editId: null,
      editText: '',
      removeId: null,
    };
  });
  const { questions, instructions, warning, editId, editText, removeId } = useStore(store);
  const size = buttonSizeForBand(ageBand);
  const ready = questions.length > 0 && questions.every((q) => q.text.trim().length > 0);
  const toEdit = (question: WorksheetQuestion) =>
    store.setState({ editId: question.id, editText: question.text });
  const saveEdit = () => {
    if (!editId || !editText.trim()) return;
    store.setState((state) => ({
      questions: state.questions.map((q) =>
        q.id === editId ? { ...q, text: editText.trim() } : q,
      ),
      editId: null,
      editText: '',
    }));
  };
  const addMissing = () => {
    const id = 'manual-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    store.setState((state) => ({
      questions: [
        ...state.questions,
        { id, sourcePage: Math.max(1, state.questions.at(-1)?.sourcePage ?? 1), sourceNumber: null, text: '' },
      ],
      editId: id,
      editText: '',
    }));
  };
  return (
    <>
      <ScrollView className="flex-1" contentContainerClassName="gap-stack p-inset">
        <Text className="font-sans text-title font-bold text-text">Check your questions</Text>
        <Text className="font-sans text-body text-text-muted">
          {subject ? subject + ' · ' : ''}{questions.length} questions detected.
          Compare each one with your worksheet. Tap Correct to fix numbers, signs,
          fractions, handwriting, or question order before Natalie begins.
        </Text>
        {allowPriorWork ? <Text variant="body" tone="muted">
          {questions.length} {questions.length === 1 ? 'problem' : 'problems'}, {questions.filter((q) => q.priorWork === 'complete').length} already done.
          Mark work your child finished before this upload. This skips it without checking the answer.
        </Text> : null}
        {warning ? (
          <View className="rounded-card border-2 border-border bg-surface-sunken p-3">
            <Text variant="body">{warning}</Text>
          </View>
        ) : null}
        {pages.filter((p) => p.kind !== 'file').length > 0 ? (
          <View className="flex-row flex-wrap gap-element">
            {pages.filter((p) => p.kind !== 'file').map((p, index) => (
              <Image
                key={p.id}
                src={p.uri}
                alt={'Original worksheet page ' + (index + 1)}
                contentFit="contain"
                className="h-36 w-28 rounded-card"
              />
            ))}
          </View>
        ) : null}
        {instructions ? (
          <View className="gap-1">
            <Text variant="label" tone="muted">Directions detected</Text>
            <Text variant="body">{instructions}</Text>
          </View>
        ) : null}
        <View className="gap-element">
          {questions.map((question, i) => (
            <View key={question.id} className="gap-element rounded-card border-2 border-border bg-surface-raised p-3">
              <View className="flex-row flex-wrap items-center justify-between gap-element">
                <Text variant="label" className="font-semibold text-text">
                  Question {i + 1} of {questions.length}
                </Text>
                <Text variant="caption" tone="muted">Page {question.sourcePage}</Text>
              </View>
              <Text variant="body" className="text-text">{question.text || 'Needs correction'}</Text>
              {allowPriorWork ? <PriorWorkMark
                value={question.priorWork ?? 'none'}
                questionNumber={question.sourceNumber ?? i + 1}
                sourcePage={question.sourcePage}
                onChange={(priorWork) => store.setState((state) => ({
                  questions: state.questions.map((q) => q.id === question.id ? { ...q, priorWork } : q),
                }))}
              /> : null}
              <View className="flex-row flex-wrap gap-element">
                <Button
                  {...buttonLook({ variant: 'ghost', size: 'sm', disabled: i === 0 })}
                  title="Earlier"
                  disabled={i === 0}
                  onPress={() => store.setState((s) => {
                    const reordered = [...s.questions];
                    [reordered[i - 1], reordered[i]] = [reordered[i]!, reordered[i - 1]!];
                    return { questions: reordered };
                  })}
                />
                <Button
                  {...buttonLook({ variant: 'ghost', size: 'sm', disabled: i === questions.length - 1 })}
                  title="Later"
                  disabled={i === questions.length - 1}
                  onPress={() => store.setState((s) => {
                    const reordered = [...s.questions];
                    [reordered[i], reordered[i + 1]] = [reordered[i + 1]!, reordered[i]!];
                    return { questions: reordered };
                  })}
                />
                <Button
                  {...buttonLook({ variant: 'outline', size: 'sm' })}
                  title="Correct"
                  onPress={() => toEdit(question)}
                  aria-label={'Correct question ' + (i + 1)}
                />
                {questions.length > 1 ? (
                  <Button
                    {...buttonLook({ variant: 'ghost', size: 'sm' })}
                    title="Remove"
                    onPress={() => store.setState({ removeId: question.id })}
                    aria-label={'Remove question ' + (i + 1)}
                  />
                ) : null}
              </View>
            </View>
          ))}
        </View>
        <Button {...buttonLook({ variant: 'outline', size: size, fullWidth: true, disabled: questions.length >= MAX_WORKSHEET_QUESTIONS })} title="Add a missing question" disabled={questions.length >= MAX_WORKSHEET_QUESTIONS} onPress={addMissing} />
        <Button
          {...buttonLook({ variant: 'highlighter', size: size, fullWidth: true, disabled: !ready })}
          title={'Confirm ' + questions.length + ' questions'}
          disabled={!ready}
          onPress={() => {
            if (ready) onConfirm(questions, instructions);
          }}
        />
        <Button {...buttonLook({ variant: 'ghost', size: size, fullWidth: true })} title="Review the scan again" onPress={onBack} />
        <Text variant="caption" tone="muted">
          The scan is only a starting point. Confirming questions does not grade or
          check answers; Natalie will guide you through them one at a time.
        </Text>
      </ScrollView>
      <Dialog
        open={editId !== null}
        onOpenChange={(next) => { if (!next) store.setState({ editId: null, editText: '' }); }}
        title="Correct the question"
        description="Use the original worksheet to fix the transcription, including signs and fraction bars."
        footer={
          <>
            <Button {...buttonLook({ variant: 'outline', size: 'sm' })} title="Cancel"
              onPress={() => store.setState({ editId: null, editText: '' })} />
            <Button {...buttonLook({ variant: 'highlighter', size: 'sm', disabled: !editText.trim() })} title="Save correction"
              disabled={!editText.trim()} onPress={saveEdit} />
          </>
        }
      >
        <Field label="Question as written">
          {({ controlProps }) => (
              <Textarea
                {...controlProps}
                autoCorrect={false}
                autoCapitalize="none"
                value={editText}
                onChangeText={(value) => store.setState({ editText: value })}
              />
            )}
        </Field>
      </Dialog>
      <Dialog
        open={removeId !== null}
        onOpenChange={(next) => { if (!next) store.setState({ removeId: null }); }}
        title="Remove this question?"
        description="Only remove it if it is a duplicate or does not belong to the worksheet."
        footer={
          <>
            <Button {...buttonLook({ variant: 'outline', size: 'sm' })} title="Keep question" onPress={() => store.setState({ removeId: null })} />
            <Button {...buttonLook({ variant: 'primary', size: 'sm' })} title="Remove question" onPress={() =>
              store.setState((s) => ({
                questions: s.questions.filter((q) => q.id !== s.removeId),
                removeId: null,
              }))
            } />
          </>
        }
      />
    </>
  );
}
