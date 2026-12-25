'use client';
// Families — the CRM rail group's second destination, rendered over ADR-109's
// real household rows, each carrying the stage rollup over its leads
// (family-groups.ts holds the pure math).
//
// Rows OPEN now: the deferral this file used to record — "there is no
// household record for a row to open" — retired when doc 28 §2's Family
// object landed as a collection. A row is a route-based door to
// /families/[familyId], the lead-detail idiom.
// SOT: docs/pack/28-crm-spec.md §2 · docs/decisions/adr-109-family-household-object.md
// SOT-KEYWORDS: families crm household list rollup stages value org openable record
// Mobbin: https://mobbin.com/screens/93a62f43-285a-43d5-aa6c-6d7af134b5c0 (Copilot
//   Money — grouped account rows: name leads, the aggregate amount holds the
//   trailing edge) ·
//   https://mobbin.com/screens/f0e0352c-2bfb-46ff-b23c-eb56b2fdd9c0 (Xero —
//   status chips ride the row between the identity and the amount) ·
//   https://mobbin.com/screens/7612f4c4-4104-4dbc-8e5f-579dde687f2b (Airtable —
//   a grouped view's header carries the record count for its group).
//   Structure only.
import { Link } from 'solito/link';
import { useRouter } from 'solito/navigation';
import { ReadFailure, badgeLook, skeletonPulse, buttonLook, emptyStateIconTile } from '../../components';
import { Badge } from '@nyc-tron/ui/components/feedback/Badge';
import { LoadingSkeleton } from '@nyc-tron/ui/components/feedback/LoadingSkeleton';
import { Button } from '@nyc-tron/ui/components/Button';
import { EmptyState } from '@nyc-tron/ui/components/feedback/EmptyState';
import { Heading, HtmlText, View } from '@acme/ui/html';
import { readFailureCopy } from '../../core/read-failure-copy.ts';
import { STAGE_TONE } from './ops.data';
import type { FamilyGroup } from './family-groups';
import { useFamilies } from './use-families';
import { GUTTER, SectionHeader } from './leads-content';
import { familyDetailPath, leadsRootPath } from './ops-paths';

function FamilyRow({ group }: { group: FamilyGroup }) {
  return (
    <Link href={familyDetailPath(group.id)} aria-label={`Open family: ${group.family}`}>
      <View className="gap-stack rounded-card border-2 border-border bg-surface-raised p-inset shadow-card">
        <View className="flex-row flex-wrap items-start justify-between gap-element">
          <View className="min-w-0 flex-1 gap-0">
            <HtmlText className="text-body font-semibold text-text">{group.family}</HtmlText>
            <HtmlText className="text-caption text-text-muted">
              {group.leads} {group.leads === 1 ? 'lead' : 'leads'} in the pipeline
            </HtmlText>
          </View>
          <HtmlText className="font-mono text-data text-text">{group.totalValue}</HtmlText>
        </View>
        <View className="flex-row flex-wrap items-center gap-element">
          {group.stages.map((stage) => (
            <Badge {...badgeLook(STAGE_TONE[stage])} key={stage} label={stage} />
          ))}
          {group.needsAttention ? <Badge {...badgeLook('attention')} label="Needs attention" /> : null}
        </View>
      </View>
    </Link>
  );
}

export function FamiliesScreen() {
  const { families, status, error, refetch } = useFamilies();
  const router = useRouter();
  /*
    The sentence comes from the CAUSE. The old copy was one string for every
    failure, so a signed-out owner was told the list was "stale, not gone" and
    handed a retry that fails identically forever.
  */
  const failure = readFailureCopy(
    error,
    'your families',
    'No household was removed and no lead moved — this is the list, not the records.',
  );

  return (
    <View className={`gap-section ${GUTTER}`}>
      <View className="gap-element">
        <Heading level={1} size="display-sm" className="text-text">
          Families
        </Heading>
        <HtmlText className="text-body-lg text-text-muted">
          Every household in the funnel, with where its leads stand.
        </HtmlText>
      </View>

      <View className="gap-stack">
        {/* The count speaks only for a settled read: "Households 0" over a
            failed fetch is a claim about the org nobody made. */}
        <SectionHeader
          title="Households"
          count={status === 'success' ? String(families.length) : undefined}
        />
        {status === 'pending' ? (
          <LoadingSkeleton className={skeletonPulse} count={4} />
        ) : status === 'error' ? (
          <ReadFailure
            title={failure.title}
            description={failure.description}
            onRetry={() => {
              void refetch();
            }}
            action={
              failure.signedOut ? (
                <Button {...buttonLook()} title="Sign in" onPress={() => router.push('/login')} />
              ) : (
                <Button
                  {...buttonLook({ variant: 'ghost' })}
                  title="Open the pipeline"
                  onPress={() => router.push(leadsRootPath())}
                />
              )
            }
          />
        ) : families.length === 0 ? (
          <EmptyState
            illustration={<View aria-hidden className={emptyStateIconTile}>{<HtmlText className="text-title">＋</HtmlText>}</View>}
            title="No families yet"
            description="Families appear here as leads join the pipeline — add your first lead on the Leads page."
            /* The copy's "add your first lead" is a live door now, not a
               sentence about a door somewhere else. */
            action={
              <Button
                {...buttonLook({ variant: 'outline' })}
                title="Add your first lead"
                onPress={() => router.push(leadsRootPath())}
              />
            }
          />
        ) : (
          <View className="gap-stack">
            {families.map((group) => (
              <FamilyRow key={group.id} group={group} />
            ))}
          </View>
        )}
      </View>
    </View>
  );
}
