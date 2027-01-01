'use client';
// SessionReportScreen — doc 34 §2's full report for the guardian, plus §3's
// share controls. The blocks themselves render through `ReportBody` (one
// component, one order — see its header); what THIS file owns is the guardian
// chrome around them: the crop URLs routed through `/api/media/view` (the one
// authenticated signing door), and the guardian-initiated teacher share —
// mint, show once, revoke.
//
// The share link renders EXACTLY ONCE, from the mutation's own response. It is
// never cached, never refetched, never reconstructable from this screen — the
// row holds a hash. Losing it means minting a fresh one, which also retires
// the old link; rotation and revocation are the same mechanism.
//
// Mobbin: https://mobbin.com/screens/1ba00325-1eb4-4bae-973c-249c2ff8ab8c (SchoolAI —
//   full session report under the roster: verdict, outcome bars, narrative) ·
//   https://mobbin.com/screens/3658eb91-9a82-4bbe-9583-2c9dccca81dc (Semrush —
//   share/export affordance rides the report header, apart from the content) ·
//   https://mobbin.com/screens/228656fd-d38f-4c46-ac78-6b5ee83981cd (Zillow —
//   generated-document states listed plainly while pending). Structure only.
// SOT: docs/pack/34-session-summary-reports.md §2 §3 §5 · docs/pack/29-bunny-media-spec.md §5
// SOT-KEYWORDS: session report screen guardian eight blocks share teacher mint revoke crop media view door
import { ReadFailure, skeletonPulse, buttonLook, emptyStateIconTile, cardLook } from '../../components';
import { LoadingSkeleton } from '@nyc-tron/ui/components/feedback/LoadingSkeleton';
import { Button } from '@nyc-tron/ui/components/Button';
import { EmptyState } from '@nyc-tron/ui/components/feedback/EmptyState';
import { Card } from '@nyc-tron/ui/components/Card';
import { Spinner } from '@nyc-tron/ui/components/feedback/Spinner';
import { Heading, Text, View } from '@acme/ui/html';
import { useRouter } from 'solito/navigation';
import { Platform } from 'react-native';
import { ReportBody } from './report-blocks.tsx';
import { useGuardianReport, useTeacherShare } from './use-reports.ts';
import { API_URL } from '../../core/api-url.ts';
import { readFailureCopy } from '../../core/read-failure-copy.ts';

/** The authenticated signing door (doc 29 §5) — never a bare CDN URL. */
const cropSrc = (url: string) => `/api/media/view?url=${encodeURIComponent(url)}`;

export function SessionReportScreen({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const { report, loading, error, notFound, retry } = useGuardianReport(sessionId);
  const { share, revoke } = useTeacherShare(sessionId);

  if (loading) {
    return (
      <View className="mx-auto w-full max-w-2xl gap-section px-inset py-section">
        <LoadingSkeleton className={skeletonPulse} count={4} />
      </View>
    );
  }

  /*
    A failed read is not a missing report. Both used to land on "Report not
    available" — so a signed-out or broken read told a parent their child's
    report was gone, which is the worse of the two sentences and the wrong one.
    The honest failure goes first; not-found is what remains.
  */
  if (error !== null) {
    const copy = readFailureCopy(
      error,
      'this report',
      'The report itself is fine — it’s still on file, and nothing about it changed.',
    );
    return (
      <View className="mx-auto w-full max-w-2xl px-inset py-section">
        <ReadFailure
          title={copy.title}
          description={copy.description}
          onRetry={retry}
          action={
            copy.signedOut ? (
              <Button
                {...buttonLook()}
                title="Sign in"
                onPress={() => {
                  router.push('/login');
                }}
              />
            ) : undefined
          }
        />
      </View>
    );
  }

  if (notFound || report === null) {
    return (
      <View className="mx-auto w-full max-w-2xl px-inset py-section">
        <EmptyState
          illustration={<View aria-hidden className={emptyStateIconTile}>{<Text className="text-title">✎</Text>}</View>}
          title="Report not available"
          description="It may still be generating, or the link may be out of date."
        />
      </View>
    );
  }

  return (
    <View className="mx-auto w-full max-w-2xl gap-section px-inset py-section">
      <ReportBody
        headline={report.headline}
        workedOn={report.workedOn}
        problems={report.problems}
        mastery={report.mastery}
        effortMoment={report.effortMoment}
        nextUp={report.nextUp}
        aid={{ kind: 'home', support: report.homeSupport }}
        facts={report.facts}
        publishedAt={report.publishedAt}
        cropSrc={cropSrc}
      />

      {Platform.OS === 'web' ? (
        <Card {...cardLook({ className: 'gap-group' })}>
          <Heading level={2} size="title">Print or save your report</Heading>
          <Text variant="body" tone="muted">
            Keep a printable record of the session, or make a follow-up practice
            sheet from questions that needed help. Your browser can save either
            as a PDF. The practice sheet reuses the actual questions; it is not
            a newly graded assessment.
          </Text>
          <View className="flex-row flex-wrap gap-element">
            <Button
              {...buttonLook({ variant: 'outline', size: 'sm' })}
              title="Print report / Save PDF"
              onPress={() => {
                if (typeof window !== 'undefined') {
                  window.open(
                    `${API_URL}/api/guardian/reports/${encodeURIComponent(sessionId)}/print?mode=report`,
                    '_blank',
                    'noopener,noreferrer',
                  );
                }
              }}
            />
            <Button
              {...buttonLook({ variant: 'outline', size: 'sm' })}
              title="Print follow-up worksheet"
              onPress={() => {
                if (typeof window !== 'undefined') {
                  window.open(
                    `${API_URL}/api/guardian/reports/${encodeURIComponent(sessionId)}/print?mode=practice`,
                    '_blank',
                    'noopener,noreferrer',
                  );
                }
              }}
            />
          </View>
        </Card>
      ) : null}

      {/* §3 — guardian-initiated teacher share. Below the report: consent is a
          decision about the content, made after reading it. */}
      <Card {...cardLook({ className: 'gap-group' })}>
        <Heading level={2} size="title" className="text-text">
          Share with a teacher
        </Heading>
        <Text variant="body" tone="muted">
          A read-only link to this report — no name, no home tips. It expires on its
          own, and you can stop sharing any time.
        </Text>
        {share.data !== undefined ? (
          <View className="gap-element">
            <Text variant="label" className="text-text-muted">Copy this link now — it is shown once</Text>
            <Text variant="data" className="font-mono text-text" selectable>
              {`${API_URL}${share.data.path}`}
            </Text>
            <Text variant="caption" tone="muted">
              Expires {new Date(share.data.expiresAt).toLocaleDateString()}
            </Text>
          </View>
        ) : null}
        <View className="flex-row gap-group">
          <Button
            {...buttonLook({ variant: 'primary', size: 'sm', disabled: share.isPending })}
            icon={share.isPending ? <Spinner size="sm" label="Loading" /> : undefined}
            title={share.data !== undefined ? 'Make a new link' : 'Create share link'}
            onPress={() => {
              share.mutate();
            }}
            loading={share.isPending}
          />
          <Button
            {...buttonLook({ variant: 'outline', size: 'sm', disabled: revoke.isPending })}
            icon={revoke.isPending ? <Spinner size="sm" label="Loading" /> : undefined}
            title="Stop sharing"
            onPress={() => {
              revoke.mutate();
            }}
            loading={revoke.isPending}
          />
        </View>
      </Card>
    </View>
  );
}
