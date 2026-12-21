'use client';
// Enrollment — the CRM rail group's third destination ("Enrollment", doc 36
// §3.4's spelling), a reframe over the EXISTING stage machinery rather than a
// new object: the leads still short of 'Enrolled', each with the one action
// this surface is for, which is the same stage POST the pipeline badge makes.
//
// The J6 dead end this surface closes: the pipeline must not END at
// 'Enrolled', so enrolled families carry the "Book sessions" exit to
// /schedule (live — the route exists on both platforms).
// struck: org.money (contract exit `enrolled_invoice`) — org.money was STRUCK
// 2026-09-02 on its own contract's failed condition (no money collection,
// Stripe unmounted, Connect absent; disposition in
// design/screens/org/org.money/contract.md). The invoicing exit stays a
// comment — a button that leads nowhere is a designed dead end (the nav flow
// law, held on-surface) — and goes live with the Stripe Connect build.
// SOT: design/screens/org/org.crm/contract.md (exits) · docs/pack/28-crm-spec.md §3 · docs/pack/36-role-navigation-flows.md §3.4
// SOT-KEYWORDS: enrollment crm stage complete enrolled book sessions schedule j6
// Mobbin: https://mobbin.com/screens/f0e0352c-2bfb-46ff-b23c-eb56b2fdd9c0 (Xero —
//   rows awaiting an action carry their quick action on the trailing edge, in
//   a section named for the state) ·
//   https://mobbin.com/screens/0ba91724-a838-4e2f-9e19-6deb22480255 (HubSpot —
//   a work queue split by state, each band a labelled group of the same rows) ·
//   https://mobbin.com/screens/63d33c52-d5a2-46c1-8441-a87a381ea758 (Relevance
//   AI — the queue's segments are states of one list, not separate lists).
//   Structure only.
import { useRouter } from 'solito/navigation';
import { ReadFailure, badgeLook, skeletonPulse, buttonLook, emptyStateIconTile } from '../../components';
import { Badge } from '@nyc-tron/ui/components/feedback/Badge';
import { LoadingSkeleton } from '@nyc-tron/ui/components/feedback/LoadingSkeleton';
import { Button } from '@nyc-tron/ui/components/Button';
import { EmptyState } from '@nyc-tron/ui/components/feedback/EmptyState';
import { Heading, HtmlText, View } from '@acme/ui/html';
import { readFailureCopy } from '../../core/read-failure-copy.ts';
import { STAGE_TONE, type Lead, type Stage } from './ops.data';
import { MANUAL_STAGES } from './stage-change';
import { useLeads } from './use-leads';
import { useStageAction } from './use-stage-action';
import { GUTTER, SectionHeader } from './leads-content';

/**
 * Every manual stage BEFORE 'Enrolled', derived from the enum rather than
 * typed, so a new stage joins the queue without this file knowing.
 */
const PRE_ENROLLED: readonly Stage[] = MANUAL_STAGES.slice(
  0,
  MANUAL_STAGES.indexOf('Enrolled'),
);

/*
  One read, sliced two ways. The service filters by a single stage at most, so
  this surface reads the pipeline once and partitions client-side — honest at
  an org's scale (the repository reads the whole org anyway), and the moment a
  stages[] predicate is worth having, ops.service.listLeads is where it goes.
*/
const ENROLLMENT_VIEW = { q: '', onlyAttention: false, sortDesc: false, limit: 100 } as const;

function EnrollmentRow({
  lead,
  action,
}: {
  lead: Lead;
  action: React.ReactNode;
}) {
  return (
    <View className="flex-row flex-wrap items-center justify-between gap-element rounded-card border-2 border-border bg-surface-raised p-inset shadow-card">
      <View className="min-w-0 flex-1 gap-0">
        <HtmlText className="text-body font-semibold text-text">{lead.family}</HtmlText>
        <HtmlText className="text-caption text-text-muted">
          {lead.learner} · {lead.subject} · {lead.value}
        </HtmlText>
      </View>
      <View className="shrink-0 flex-row items-center gap-element">
        <Badge {...badgeLook(STAGE_TONE[lead.stage])} label={lead.stage} />
        {action}
      </View>
    </View>
  );
}

export function EnrollmentScreen() {
  const router = useRouter();
  const { rows: serverRows, status, error, queryKey, refetch } = useLeads(ENROLLMENT_VIEW);
  const { rows, moveStage, pending, error: writeError } = useStageAction(serverRows, queryKey);

  const inProgress = rows.filter((l) => PRE_ENROLLED.includes(l.stage));
  const enrolled = rows.filter((l) => l.stage === 'Enrolled');
  const enrollmentFailure = readFailureCopy(
    error,
    'the enrollment queue',
    'No conversion was lost and no family moved stage — this is the list, not the pipeline.',
  );

  return (
    <View className={`gap-section ${GUTTER}`}>
      <View className="gap-element">
        <Heading level={1} size="display-sm" className="text-text">
          Enrollment
        </Heading>
        <HtmlText className="text-body-lg text-text-muted">
          Finish converting families, then hand them to scheduling.
        </HtmlText>
      </View>

      {writeError ? (
        <View className="flex-row items-center gap-element rounded-control border-2 border-redpen px-inset-tight py-element">
          <HtmlText className="text-body text-redpen">{writeError}</HtmlText>
        </View>
      ) : null}

      {status === 'pending' ? (
        <LoadingSkeleton className={skeletonPulse} count={4} />
      ) : status === 'error' ? (
        /* The kit's read-failure block, not a fourth private copy of it — and
           the sentence comes from the cause, so a signed-out staffer is sent to
           sign in rather than round a retry that cannot succeed. */
        <ReadFailure
          title={enrollmentFailure.title}
          description={enrollmentFailure.description}
          onRetry={() => {
            void refetch();
          }}
          action={
            enrollmentFailure.signedOut ? (
              <Button {...buttonLook()} title="Sign in" onPress={() => router.push('/login')} />
            ) : null
          }
        />
      ) : (
        <>
          <View className="gap-stack">
            <SectionHeader title="Ready to complete" count={String(inProgress.length)} />
            {/* The cap is STATED, not silent: this surface reads one page of
                ENROLLMENT_VIEW.limit rows and slices it, so a pipeline past
                that size would quietly drop families from the queue — the
                reader deserves the caveat the code lives with. */}
            <HtmlText className="text-caption text-text-muted">
              Reads the first {ENROLLMENT_VIEW.limit} pipeline rows — a larger pipeline pages on
              the Leads screen.
            </HtmlText>
            {inProgress.length === 0 ? (
              <EmptyState
                illustration={<View aria-hidden className={emptyStateIconTile}>{<HtmlText className="text-title">＋</HtmlText>}</View>}
                title="Nothing mid-conversion"
                description="Every family in the pipeline is either enrolled or brand new — add leads on the Leads page."
              />
            ) : (
              <View className="gap-stack">
                {inProgress.map((lead) => (
                  <EnrollmentRow
                    key={lead.id}
                    lead={lead}
                    action={
                      <Button
                        {...buttonLook({ size: 'sm', disabled: pending })}
                        title="Complete enrollment"
                        disabled={pending}
                        onPress={() => moveStage({ leadId: lead.id, to: 'Enrolled' })}
                      />
                    }
                  />
                ))}
              </View>
            )}
          </View>

          <View className="gap-stack">
            <SectionHeader title="Enrolled — next steps" count={String(enrolled.length)} />
            {enrolled.length === 0 ? (
              <HtmlText className="text-body text-text-muted">
                Completed enrollments land here with their booking step.
              </HtmlText>
            ) : (
              <View className="gap-stack">
                {enrolled.map((lead) => (
                  <EnrollmentRow
                    key={lead.id}
                    lead={lead}
                    action={
                      <Button
                        {...buttonLook({ variant: 'outline', size: 'sm' })}
                        title="Book sessions"
                        /*
                          DECISION — no ?familyId= passthrough: BookingForm's
                          props are onDone/onOpenEditorSettings only and the
                          schedule feature reads no search params, so a param
                          here would be a message nobody receives. Preselecting
                          the family lands WITH a BookingForm prop for it.
                        */
                        onPress={() => router.push('/schedule')}
                      />
                    }
                  />
                ))}
              </View>
            )}
          </View>
        </>
      )}
    </View>
  );
}
