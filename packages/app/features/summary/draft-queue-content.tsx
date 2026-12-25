'use client';
// SummaryQueueScreen — doc 34 §5's Cool surface on the doc 28 DataTable: the
// draft-review queue (human sessions; the AI drafts, the human owns) plus the
// per-learner report trail practitioner research says drives renewals.
//
// NOT AN OPS/CRM SURFACE. It lives in `features/summary`, which
// `tooling/check-crm-wall.mjs` walls off from the CRM roots — a session report
// in a sales pipeline is doc 34 §1's flattery machine industrialised. The
// boundary here is the staff `write` capability inside the service.
//
// Suppression demands its reason inline, before the request leaves the screen:
// §3's "logged suppression, never silent deletion" starts at the form — there
// is no one-click takedown.
//
// Mobbin: https://mobbin.com/screens/e1a5b7cb-1f3b-4c3b-8930-feee1c348ec5 (Buffer —
//   review list: content text, status column, approve action on the row set) ·
//   https://mobbin.com/screens/cc23ae81-6fb9-4482-9273-74336475ef3e (Toggl Track —
//   pending-review queue as a plain table, reviewer action per row) ·
//   https://mobbin.com/screens/58f534f3-fba7-457e-8277-03fe67a1321a (Customer.io —
//   status-first delivery table, colored status trailing) ·
//   https://mobbin.com/screens/d88fb281-f99f-40b8-af4a-cade39b716c2 (Featurebase —
//   status filter above, status pill on the row). Structure only.
// SOT: docs/pack/34-session-summary-reports.md §5 · docs/pack/08-visual-hierarchy-spacing-spec.md §4.6 · docs/pack/23-crm-spec.md §2
// SOT-KEYWORDS: summary queue screen drafts approve suppress reason cool datatable trail viewed rate
import { useState } from 'react';
import { useRouter } from 'solito/navigation';
import { isCollapsed, notify, useAdaptivePaneSelection, useWindowSizeClass, badgeLook, buttonLook, emptyStateIconTile, skeletonPulse } from '../../components';
import { Badge } from '@nyc-tron/ui/components/feedback/Badge';
import { Button } from '@nyc-tron/ui/components/Button';
import { DataTable, type TronColumnDef } from '@nyc-tron/ui/components/data/DataTable';
import { LoadingSkeleton } from '@nyc-tron/ui/components/feedback/LoadingSkeleton';
import { EmptyState } from '@nyc-tron/ui/components/feedback/EmptyState';
import { Spinner } from '@nyc-tron/ui/components/feedback/Spinner';
import { Heading, Text, Pressable, TextInput, View } from '@acme/ui/html';
import type { SummaryQueueRow } from './summary.service.ts';
import { useSummaryQueue } from './use-reports.ts';

/**
 * The assignment-detail propagation-naming idiom (its Publish confirm): the
 * moment approval makes a report visible to someone else, the confirmation
 * names who. The learner id is the honest label — the queue row carries no
 * display name (the class-roster identity decision).
 */
export const approvedNote = (learnerId: string) =>
  `Report is now visible to ${learnerId}'s guardian`;

const STATUS_TONE = {
  generating: 'neutral',
  draft: 'attention',
  published: 'success',
  suppressed: 'neutral',
} as const;

export function SummaryQueueScreen() {
  const router = useRouter();
  const { rows, loading, error, act, retry } = useSummaryQueue();
  /*
    Ephemeral form state for the one suppression in flight — which row, and the
    reason being typed. Screen-local by design: nothing outside this form ever
    reads it, and it must not survive navigation.
  */
  const [suppressing, setSuppressing] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  /*
    Pane-aware, route-safe (doc 37 §3.2/§3.3): inside an AdaptivePanes host at
    an expanded width, the headline SELECTS the draft into the detail pane
    beside this queue (the host's scoped store — selection survives the fold).
    On compact, and anywhere with no host (the ops web surface), the table is
    byte-for-byte today's behaviour: no press affordance, actions on the row.
  */
  const { selectedId, select } = useAdaptivePaneSelection();
  const sizeClass = useWindowSizeClass();
  const paneOpen = select !== null && !isCollapsed(sizeClass);

  const columns: TronColumnDef<SummaryQueueRow>[] = [
    {
      id: 'createdAt',
      header: 'Created',
      accessorKey: 'createdAt',
      cell: ({ row }) => (
        <Text variant="data" className="font-mono text-text">
          {new Date(row.original.createdAt).toLocaleDateString()}
        </Text>
      ),
    },
    {
      id: 'headline',
      header: 'Report',
      accessorKey: 'headline',
      // The headline is the press target for pane selection — a real control,
      // not a row-level hit area, so the Approve/Suppress buttons in the
      // trailing cell never fight it for the tap.
      cell: ({ row }) =>
        paneOpen ? (
          <Pressable
            onPress={() => {
              select(row.original.sessionId);
            }}
            aria-label={`Open draft: ${row.original.headline}`}
          >
            <Text variant="body" className="text-text underline" numberOfLines={2}>
              {row.original.headline}
            </Text>
          </Pressable>
        ) : (
          <Text variant="body" className="text-text" numberOfLines={2}>
            {row.original.headline}
          </Text>
        ),
    },
    {
      id: 'attempted',
      header: 'Attempted',
      accessorKey: 'attempted',
      cell: ({ row }) => (
        <Text variant="data" className="font-mono text-text">{row.original.attempted}</Text>
      ),
    },
    {
      id: 'independent',
      header: 'On own',
      accessorKey: 'solvedIndependently',
      cell: ({ row }) => (
        <Text variant="data" className="font-mono text-text">
          {row.original.solvedIndependently}
        </Text>
      ),
    },
    {
      id: 'viewed',
      header: 'Viewed',
      accessorKey: 'guardianViewedAt',
      // §5's honest metric, per row: viewed or not yet — never open counts.
      cell: ({ row }) => (
        <Text variant="data" className="font-mono text-text-muted">
          {row.original.guardianViewedAt !== null ? 'viewed' : '—'}
        </Text>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      accessorKey: 'status',
      cell: ({ row }) => (
        <Badge {...badgeLook(STATUS_TONE[row.original.status])} label={row.original.status} />
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <View className="flex-row gap-element">
          {row.original.status === 'draft' ? (
            <Button
              {...buttonLook({ variant: 'primary', size: 'sm', disabled: act.isPending })}
              icon={act.isPending ? <Spinner size="sm" label="Loading" /> : undefined}
              title="Approve"
              loading={act.isPending}
              onPress={() => {
                const { sessionId, learnerId } = row.original;
                act.mutate(
                  { action: 'approve', sessionId },
                  // Approval propagates (doc 34: the family can now read it),
                  // and the confirmation names that propagation.
                  { onSuccess: () => notify.success(approvedNote(learnerId)) },
                );
              }}
            />
          ) : null}
          {row.original.status !== 'suppressed' ? (
            <Button
              {...buttonLook({ variant: 'ghost', size: 'sm' })}
              title="Suppress"
              onPress={() => {
                setSuppressing(row.original.sessionId);
                setReason('');
              }}
            />
          ) : null}
        </View>
      ),
    },
  ];

  // Display-only current row: the pane's selectedId drives Tron DataTable's
  // current-row treatment (aria-current), so the queue shows which draft the
  // detail pane holds. Row ids are sessionIds.
  const currentRowId = paneOpen && selectedId !== null ? selectedId : undefined;

  return (
    <View className="mx-auto w-full max-w-5xl gap-section px-inset py-section">
      <View className="gap-element">
        <Heading level={1} size="display-sm" className="text-text">
          Session reports
        </Heading>
        <Text variant="body" tone="muted">
          Drafts wait for a human; the trail below them is what families were shown.
        </Text>
      </View>

      {suppressing !== null ? (
        <View className="gap-group rounded-card border-2 border-border bg-surface-raised p-inset">
          <Text variant="label" className="text-text-muted">
            Why is this report being pulled? The reason is kept with the record.
          </Text>
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder="Generation error, safety miss…"
            className="min-h-row-cool rounded-input border-2 border-border bg-surface px-inset-tight text-body text-text"
            aria-label="Suppression reason"
          />
          <View className="flex-row gap-group">
            <Button
              {...buttonLook({ variant: 'danger', size: 'sm', disabled: (reason.trim() === '') || (act.isPending) })}
              icon={act.isPending ? <Spinner size="sm" label="Loading" /> : undefined}
              title="Suppress report"
              disabled={reason.trim() === ''}
              loading={act.isPending}
              onPress={() => {
                act.mutate(
                  { action: 'suppress', sessionId: suppressing, reason },
                  { onSuccess: () => { setSuppressing(null); } },
                );
              }}
            />
            <Button
              {...buttonLook({ variant: 'ghost', size: 'sm' })}
              title="Cancel"
              onPress={() => { setSuppressing(null); }}
            />
          </View>
        </View>
      ) : null}

      {error ? (
        /* Retry in place (the tutor-incidents rule) — and no developer
           copy: "check the API" is a sentence for us, not for the human
           clearing a queue. */
        <View className="gap-element">
          <Text variant="body" tone="muted">
            The queue could not load. Nothing has changed in your reports — this screen just
            needs a connection.
          </Text>
          <Button {...buttonLook({ variant: 'outline', className: 'self-start' })} title="Try again" onPress={retry} />
        </View>
      ) : loading ? (
        <LoadingSkeleton className={skeletonPulse} variant="line" count={4} />
      ) : rows.length === 0 ? (
        <EmptyState
          illustration={<View aria-hidden className={emptyStateIconTile}>{<Text className="text-title">✎</Text>}</View>}
          title="No reports yet"
          description="Reports appear here as sessions close."
          /* The live exit: an empty queue's next act is running a session,
             which starts from Today. '/' is tutor.today on both platforms —
             the mobile dispatcher lands the tutor shell there and web's
             HomeContent renders TutorTodayContent for the tutor hat — so
             the href needs no fork. */
          action={
            <Button
              {...buttonLook({ variant: 'outline' })}
              title="Go to Today"
              onPress={() => {
                router.push('/');
              }}
            />
          }
        />
      ) : (
        <DataTable
          data={rows as SummaryQueueRow[]}
          columns={columns}
          getRowId={(row) => row.sessionId}
          currentRowId={currentRowId}
          emptyLabel="No reports yet"
          accessibilityLabel="Session reports"
        />
      )}
    </View>
  );
}
