'use client';
// S25 · Teacher onboarding — Google in → class → roster → first assignment out.
// Cool dial: an educator's working surface.
//
// Mobbin: https://mobbin.com/flows/268f654c-2b21-48ed-85de-eb740c1d7632 (Duolingo
// for Schools "Join a Classroom" — a short fixed-length code in per-character
// boxes, and what joining GRANTS stated in plain words ABOVE the input rather
// than in terms nobody opens) · https://mobbin.com/flows/3d9fc7d8-70ba-46c7-be13-8c55c636f1ff
// (Quizlet — a QR is the primary classroom join affordance with "enter the code
// instead" always visible; projecting beats reading six letters aloud) ·
// https://mobbin.com/flows/e2b38c2a-ce08-40d0-997e-c846b5022a46 (Preply — a
// numbered get-started card that keeps the finished steps visible beside the
// current one). Structure only; style stays on docs 02/08.
// SOT: docs/pack/06-auth-onboarding-spec.md §5
// SOT-KEYWORDS: onboarding teacher s25 class roster join code guardian assignment
import { Section, View, Span as TWText, Heading, Text } from '@acme/ui/html';
import { Dial, FadeIn, PressScale, badgeLook, buttonLook, cardLook } from '../../../components';
import { Badge } from '@nyc-tron/ui/components/feedback/Badge';
import { Button } from '@nyc-tron/ui/components/Button';
import { TextField } from '@nyc-tron/ui/components/TextField';
import { Card } from '@nyc-tron/ui/components/Card';
import { Textarea } from '@nyc-tron/ui/components/forms/Textarea';
import { Field } from '@nyc-tron/ui/components/forms/Field';
import { parseInvitees } from '../business/steps';
import { useTeacherOnboarding } from './store';
import {
  canAdvance,
  joinOptions,
  nextStep,
  previousStep,
  stepProgress,
  ASSIGNMENT_TEMPLATES,
  GRADE_BANDS,
} from './steps';

export function TeacherOnboardingContent({ onExit }: { onExit: () => void }) {
  const { step, draft, setStep, patch, chooseBand, setGuardianEmails, chooseTemplate, sendAssignment } =
    useTeacherOnboarding();
  const { index, total } = stepProgress(step);
  const back = previousStep(step);
  const forward = nextStep(step);
  const advance = () => (forward ? setStep(forward) : onExit());

  return (
    <Dial temperature="cool">
      <View className="gap-group">
        <FadeIn>
          <View className="flex-row items-center justify-between rounded-card border-2 border-border bg-surface-sunken p-inset-tight">
            <Text variant="label" tone="muted">
              Step {index} of {total}
            </Text>
            <View className="flex-row items-center gap-element">
              {draft.code ? <Badge {...badgeLook('primary')} label={draft.code} /> : null}
              {/* H3/H4: the same way out S21 offers. */}
              <Button {...buttonLook({ variant: 'ghost', size: 'sm' })} title="Save & exit" onPress={onExit} />
            </View>
          </View>
        </FadeIn>

        {step === 'account' ? (
          <Section className="gap-stack">
            <Heading level={1} size="title">
              Set up your class
            </Heading>
            <TWText className="text-body text-text">
              A few minutes: your class, how students join, and one assignment out the door.
            </TWText>
            <Button
              {...buttonLook({ variant: draft.google ? 'outline' : 'primary' })}
              title="Continue with Google"
              onPress={() => patch({ google: true })}
            />
            <Text variant="label" tone="muted">
              or use your school email
            </Text>
            <TextField id="teacher-onboarding-content-email"
              label="Email"
              value={draft.email}
              onChangeText={(email: string) => patch({ email, google: false })}
            />
          </Section>
        ) : null}

        {step === 'class' ? (
          <Section className="gap-group">
            <Heading level={1} size="title">
              Your class
            </Heading>
            <TextField id="teacher-onboarding-content-school"
              label="School"
              helperText="Optional."
              value={draft.school}
              onChangeText={(school: string) => patch({ school })}
            />
            <TextField id="teacher-onboarding-content-class-name"
              label="Class name"
              helperText="What you call it — students will see this."
              value={draft.className}
              onChangeText={(className: string) => patch({ className })}
            />
            <View className="gap-stack">
              <Text variant="label" tone="muted">
                Grades
              </Text>
              {/* The band is not cosmetic: it decides which ways in are lawful,
                  which is why each option says what it means for the class. */}
              {GRADE_BANDS.map((band) => {
                const on = draft.gradeBand === band.id;
                return (
                  <PressScale
                    key={band.id}
                    onPress={() => chooseBand(band.id)}
                    accessibilityState={{ selected: on }}
                    className={[
                      'min-h-target-adult justify-center rounded-card border-2 p-inset-tight',
                      on ? 'border-strong bg-highlighter' : 'border-border bg-surface-raised',
                    ].join(' ')}
                  >
                    <TWText className="text-body font-semibold text-text">{band.label}</TWText>
                    <TWText className="text-caption text-text-muted">{band.note}</TWText>
                  </PressScale>
                );
              })}
            </View>
          </Section>
        ) : null}

        {step === 'roster' ? <Roster onSetGuardianEmails={setGuardianEmails} /> : null}

        {step === 'assignment' ? (
          <Section className="gap-group">
            <Heading level={1} size="title">
              Send them something today
            </Heading>
            {/* Finished work, not an empty composer — the brief's metric is "first
                assignment sent", and a blank page on day one is how that is missed. */}
            <TWText className="text-body text-text">
              Pick one to send now. You can change any of it afterwards.
            </TWText>
            {ASSIGNMENT_TEMPLATES.map((template) => {
              const on = draft.templateId === template.id;
              return (
                <PressScale
                  key={template.id}
                  onPress={() => chooseTemplate(template.id)}
                  accessibilityState={{ selected: on }}
                  className={[
                    'rounded-card border-2 p-inset',
                    on ? 'border-strong bg-highlighter' : 'border-border bg-surface-raised',
                  ].join(' ')}
                >
                  <View className="flex-row items-center justify-between">
                    <TWText className="text-body font-semibold text-text">{template.title}</TWText>
                    <TWText className="text-caption text-text-muted">
                      about {template.minutes} min
                    </TWText>
                  </View>
                  <TWText className="text-caption text-text-muted">{template.description}</TWText>
                </PressScale>
              );
            })}
          </Section>
        ) : null}

        <View className="flex-row items-center gap-element">
          {back ? <Button {...buttonLook({ variant: 'outline' })} title="Back" onPress={() => setStep(back)} /> : null}
          <Button
            {...buttonLook({ disabled: !canAdvance(step, draft), className: 'flex-1' })}
            title={step === 'assignment' ? 'Send it' : 'Continue'}
            disabled={!canAdvance(step, draft)}
            onPress={() => {
              if (step === 'assignment') sendAssignment();
              advance();
            }}
          />
        </View>
      </View>
    </Dial>
  );
}

/**
 * How students get in. The options come from the class's grade band, not from a
 * picker: under 13 the only lawful route is a guardian who consents, and a
 * teacher who could pick "class code" for a third-grade class would be creating
 * child accounts (doc 06 §2/§5 forbid exactly that).
 */
function Roster({ onSetGuardianEmails }: { onSetGuardianEmails: (emails: string[]) => void }) {
  const draft = useTeacherOnboarding((s) => s.draft);
  const options = draft.gradeBand ? joinOptions(draft.gradeBand) : [];

  return (
    <Section className="gap-group">
      <Heading level={1} size="title">
        How students join
      </Heading>
      {options.map((option) => (
        <Card {...cardLook({ className: 'gap-stack' })} key={option.method}>
          <View className="flex-row items-center justify-between">
            <TWText className="text-body font-semibold text-text">{option.label}</TWText>
            {option.method === 'class-code' ? <Badge {...badgeLook('primary')} label={draft.code} /> : null}
          </View>
          {/* Duolingo states what the code grants before anyone uses it. */}
          <TWText className="text-body text-text">{option.grants}</TWText>

          {option.method === 'class-code' ? (
            <TWText className="text-caption text-text-muted">
              Project it or read it out. We ask each student their date of birth when they redeem
              it, and anyone under 13 is sent to their guardian instead.
            </TWText>
          ) : (
            <View className="gap-stack">
              <Field label="Guardian email addresses" description="Theirs, not the students'. Paste a list — commas, spaces or new lines all work.">
                {({ controlProps }) => (
                    <Textarea
                      {...controlProps}
                      value={draft.guardianEmails.join('\n')}
                      onChangeText={(text: string) => onSetGuardianEmails(parseInvitees(text))}
                    />
                  )}
              </Field>
              <Text variant="label" tone="muted">
                {draft.guardianEmails.length === 0
                  ? 'You can send these later — the class works without them.'
                  : `${draft.guardianEmails.length} guardians will get a join link`}
              </Text>
            </View>
          )}
        </Card>
      ))}
    </Section>
  );
}
