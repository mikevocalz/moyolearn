// GET /api/ops/sessions/calendar — real org-scoped calendar resources and events.
// The org and tutor roster are resolved from the authenticated membership; neither
// can be supplied by the client. Times are returned as ISO instants for the grid.
// SOT: ADR-110 · docs/pack/04-screen-briefs.md (S1) · CONTRIBUTING.md (The block)
import { NextRequest, NextResponse } from 'next/server';
import { getPayload } from 'payload';
import config from '@payload-config';
import { resourceAccents } from '@acme/theme';
import { protectedOperation, MembershipDenied, CapabilityDenied } from '@acme/app/server';
import { auth } from '@/lib/auth';
import { reportRouteError } from '@/lib/report-error';

const STAFF_ROLES = new Set(['owner', 'manager', 'scheduler']);

function dateKeyInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function isValidDateKey(key: string): boolean {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(key)) return false;
  const [year, month, day] = key.split('-').map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  return value.getUTCFullYear() === year &&
    value.getUTCMonth() + 1 === month &&
    value.getUTCDate() === day;
}

function addDateKey(key: string, delta: number): string {
  const [year, month, day] = key.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + delta));
  return [next.getUTCFullYear(), String(next.getUTCMonth() + 1).padStart(2, '0'), String(next.getUTCDate()).padStart(2, '0')].join('-');
}

/** Resolve a wall-clock hour to an instant in the supplied IANA zone. */
function zonedHour(key: string, hour: number, timeZone: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  const utcGuess = Date.UTC(year, month - 1, day, hour);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(utcGuess));
  const part = (name: string) => Number(parts.find((entry) => entry.type === name)?.value ?? 0);
  const representedAsUtc = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return new Date(utcGuess - (representedAsUtc - utcGuess));
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const requestedZone = params.get('timeZone') ?? 'America/New_York';
    // Intl validates the IANA identifier and prevents malformed zone data from
    // reaching the SQL boundary calculation.
    new Intl.DateTimeFormat('en-US', { timeZone: requestedZone });
    const requestedDate = params.get('date');
    if (requestedDate && !isValidDateKey(requestedDate)) {
      return NextResponse.json({ error: 'Invalid calendar date.' }, { status: 400 });
    }
    const date = requestedDate ?? dateKeyInZone(new Date(), requestedZone);
    const view = params.get('view') === 'week' ? 'week' : 'day';
    const [year, month, dayOfMonth] = date.split('-').map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, dayOfMonth)).getUTCDay();
    const rangeStart = view === 'week' ? addDateKey(date, -weekday) : date;
    const rangeEnd = view === 'week' ? addDateKey(rangeStart, 7) : addDateKey(date, 1);
    const start = zonedHour(rangeStart, 0, requestedZone);
    const end = zonedHour(rangeEnd, 0, requestedZone);
    // Keep the selected day for the mini-calendar; the grid derives its week
    // columns from this instant in the same requested IANA zone.
    const dayStart = zonedHour(date, 8, requestedZone);

    const day = await protectedOperation(
      auth,
      request.headers,
      async (ctx) => {
        if (!ctx.orgId) return null;
        const authContext = await auth.$context;
        const members = await authContext.adapter.findMany<{ userId: string; role: string }>({
          model: 'member',
          where: [{ field: 'organizationId', value: ctx.orgId }],
          limit: 100,
        });
        const staff = members.filter((member) => STAFF_ROLES.has(member.role));
        const users = await Promise.all(staff.map((member) =>
          authContext.internalAdapter.findUserById(member.userId).catch(() => null),
        ));
        const resources = staff.map((member, index) => ({
          id: member.userId,
          name: (users[index] as { name?: string | null } | null)?.name ?? member.userId,
          accent: resourceAccents[index % resourceAccents.length],
        }));
        const resourceIds = new Set(resources.map((resource) => resource.id));
        const payload = await getPayload({ config });
        const { docs } = await payload.find({
          collection: 'sessions',
          where: {
            and: [
              { orgId: { equals: ctx.orgId } },
              { status: { in: ['scheduled', 'completed', 'missed'] } },
              { scheduledAt: { greater_than_equal: start.toISOString() } },
              { scheduledAt: { less_than: end.toISOString() } },
            ],
          },
          sort: 'scheduledAt',
          limit: 500,
          depth: 0,
        });
        const events = docs
          .filter((row) => resourceIds.has(row.tutorAuthId))
          .map((row) => ({
            id: String(row.id),
            resourceId: row.tutorAuthId,
            title: [row.learner, row.subject].filter(Boolean).join(' · '),
            learner: row.learner,
            subject: row.subject ?? '',
            learnerRef: row.learnerRef ?? undefined,
            mode: row.mode,
            joinUrl: row.joinUrl ?? undefined,
            room: row.room ?? undefined,
            start: row.scheduledAt,
            end: row.endsAt,
            kind: 'lesson' as const,
            status: row.status,
          }));
        return {
          dayStart: dayStart.toISOString(),
          timeZone: requestedZone,
          startHour: 8,
          endHour: 20,
          resources,
          events,
        };
      },
      {
        requires: 'export',
        requiresMembership: ['owner', 'manager', 'scheduler'],
        telemetry: { op: 'ops.sessions.calendar', resource: 'sessions', action: 'read' },
      },
    );
    if (!day) return NextResponse.json({ error: 'Organization not found.' }, { status: 404 });
    return NextResponse.json({ day });
  } catch (error) {
    if (error instanceof Error) reportRouteError(error);
    const message = error instanceof Error ? error.message : 'Server error';
    const status = error instanceof CapabilityDenied || error instanceof MembershipDenied
      ? error.status
      : message === 'Unauthenticated' ? 401 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
