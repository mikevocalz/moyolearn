// GET /api/ops/sessions — today's scheduled human sessions for the ops hero.
// SOT: docs/decisions/adr-110-sessions-object.md · CONTRIBUTING.md (The block)
// SOT-KEYWORDS: ops api sessions today hero protected operation route
import { NextRequest, NextResponse } from 'next/server';
import {
  CapabilityDenied,
  MembershipDenied,
  MEMBERSHIP_ROLES,
  listSessions,
  protectedOperation,
} from '@acme/app/server';
import { loadSessions } from '@/lib/sessions.repository';
import { auth } from '@/lib/auth';
import { reportRouteError } from '@/lib/report-error';
import { getPayload } from 'payload';
import config from '@payload-config';

type BookingBody = {
  id?: string;
  tutorAuthId?: string;
  learner?: string;
  learnerRef?: string;
  subject?: string;
  scheduledAt?: string;
  endsAt?: string;
  mode?: 'virtual' | 'in-person';
  joinUrl?: string;
  room?: string;
};

const STAFF_ROLES = new Set(['owner', 'manager', 'scheduler']);

function parseBooking(value: unknown): Required<Pick<BookingBody, 'tutorAuthId' | 'learner' | 'scheduledAt' | 'endsAt' | 'mode'>> &
  Pick<BookingBody, 'learnerRef' | 'subject' | 'joinUrl' | 'room'> | null {
  if (!value || typeof value !== 'object') return null;
  const body = value as BookingBody;
  if (typeof body.tutorAuthId !== 'string' || !body.tutorAuthId.trim()) return null;
  if (typeof body.learner !== 'string' || !body.learner.trim() || body.learner.trim().length > 160) return null;
  if (typeof body.scheduledAt !== 'string' || typeof body.endsAt !== 'string') return null;
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(body.scheduledAt) || !/(Z|[+-]\d{2}:\d{2})$/.test(body.endsAt)) return null;
  const start = Date.parse(body.scheduledAt);
  const end = Date.parse(body.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start <= Date.now() || end <= start || end - start > 4 * 60 * 60 * 1000) return null;
  if (body.mode !== 'virtual' && body.mode !== 'in-person') return null;
  const joinUrl = typeof body.joinUrl === 'string' ? body.joinUrl.trim() : '';
  const room = typeof body.room === 'string' ? body.room.trim() : '';
  if (body.mode === 'virtual') {
    try { if (new URL(joinUrl).protocol !== 'https:') return null; } catch { return null; }
  } else if (!room || room.length > 160) return null;
  return {
    tutorAuthId: body.tutorAuthId.trim(),
    learner: body.learner.trim(),
    ...(typeof body.learnerRef === 'string' && body.learnerRef.trim() ? { learnerRef: body.learnerRef.trim() } : {}),
    ...(typeof body.subject === 'string' && body.subject.trim() ? { subject: body.subject.trim().slice(0, 120) } : {}),
    scheduledAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    mode: body.mode,
    ...(body.mode === 'virtual' ? { joinUrl } : { room }),
  };
}

async function canAssignTutor(orgId: string, tutorAuthId: string): Promise<boolean> {
  const context = await auth.$context;
  const members = await context.adapter.findMany<{ userId: string; role: string }>({
    model: 'member',
    where: [
      { field: 'organizationId', value: orgId },
      { field: 'userId', value: tutorAuthId },
    ],
    limit: 1,
  });
  return Boolean(members[0] && STAFF_ROLES.has(members[0].role));
}

async function isActiveLearner(payload: Awaited<ReturnType<typeof getPayload>>, orgId: string, learnerAuthId: string): Promise<boolean> {
  const { docs } = await payload.find({
    collection: 'enrollments',
    where: {
      and: [
        { orgId: { equals: orgId } },
        { learnerAuthId: { equals: learnerAuthId } },
        { status: { equals: 'active' } },
      ],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  });
  return docs.length > 0;
}

function isOverlapError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; constraint?: unknown; message?: unknown; cause?: unknown };
  if (candidate.code === '23P01' || (candidate.constraint === 'sessions_no_tutor_overlap' || candidate.constraint === 'sessions_no_overlapping_participants') ||
      (typeof candidate.message === 'string' && candidate.message.includes('session_overlap'))) return true;
  return isOverlapError(candidate.cause);
}

async function readBody(request: NextRequest): Promise<BookingBody | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' ? body as BookingBody : null;
  } catch {
    return null;
  }
}

/** Create a persisted appointment. The database trigger is the final concurrency guard. */
export async function POST(request: NextRequest) {
  try {
    const body = await readBody(request);
    const booking = parseBooking(body);
    if (!booking) return NextResponse.json({ error: 'Invalid booking details.' }, { status: 400 });

    const session = await protectedOperation(
      auth,
      request.headers,
      async (ctx) => {
        if (!ctx.orgId) return null;
        if (!(await canAssignTutor(ctx.orgId, booking.tutorAuthId))) return null;
        const payload = await getPayload({ config });
        if (booking.learnerRef && !(await isActiveLearner(payload, ctx.orgId, booking.learnerRef))) return null;
        return payload.create({
          collection: 'sessions',
          overrideAccess: true,
          data: {
            orgId: ctx.orgId,
            tutorAuthId: booking.tutorAuthId,
            learner: booking.learner,
            ...(booking.learnerRef ? { learnerRef: booking.learnerRef } : {}),
            ...(booking.subject ? { subject: booking.subject } : {}),
            scheduledAt: booking.scheduledAt,
            endsAt: booking.endsAt,
            mode: booking.mode,
            ...(booking.joinUrl ? { joinUrl: booking.joinUrl } : {}),
            ...(booking.room ? { room: booking.room } : {}),
            status: 'scheduled',
          },
        });
      },
      {
        requires: 'write',
        requiresMembership: ['owner', 'manager', 'scheduler'],
        telemetry: { op: 'ops.sessions.create', resource: 'sessions', action: 'write' },
      },
    );
    if (!session) return NextResponse.json({ error: 'Tutor or learner is not active in this organization.' }, { status: 403 });
    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    if (isOverlapError(error)) return NextResponse.json({ error: 'That tutor already has a session during this time.' }, { status: 409 });
    if (error instanceof Error) reportRouteError(error);
    const message = error instanceof Error ? error.message : 'Server error';
    const status = error instanceof MembershipDenied || error instanceof CapabilityDenied
      ? error.status
      : message === 'Unauthenticated' ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

/** Reschedule or reassign a session within the caller's organization. */
export async function PATCH(request: NextRequest) {
  try {
    const body = await readBody(request);
    if (!body || typeof body.id !== 'string' || !body.id.trim()) {
      return NextResponse.json({ error: 'A session id is required.' }, { status: 400 });
    }
    const booking = parseBooking(body);
    if (!booking) return NextResponse.json({ error: 'Invalid booking details.' }, { status: 400 });

    const result = await protectedOperation(
      auth,
      request.headers,
      async (ctx) => {
        if (!ctx.orgId || !(await canAssignTutor(ctx.orgId, booking.tutorAuthId))) return null;
        const payload = await getPayload({ config });
        if (booking.learnerRef && !(await isActiveLearner(payload, ctx.orgId, booking.learnerRef))) return null;
        return payload.update({
          collection: 'sessions',
          where: {
            and: [
              { id: { equals: Number(body.id) || body.id } },
              { orgId: { equals: ctx.orgId } },
              { status: { equals: 'scheduled' } },
            ],
          },
          overrideAccess: true,
          limit: 1,
          data: {
            tutorAuthId: booking.tutorAuthId,
            learner: booking.learner,
            ...(booking.learnerRef ? { learnerRef: booking.learnerRef } : {}),
            ...(booking.subject ? { subject: booking.subject } : {}),
            scheduledAt: booking.scheduledAt,
            endsAt: booking.endsAt,
            mode: booking.mode,
            joinUrl: booking.joinUrl ?? null,
            room: booking.room ?? null,
          },
        });
      },
      {
        requires: 'write',
        requiresMembership: ['owner', 'manager', 'scheduler'],
        telemetry: { op: 'ops.sessions.reschedule', resource: 'sessions', action: 'write' },
      },
    );
    if (!result) return NextResponse.json({ error: 'Session, tutor or learner not found in this organization.' }, { status: 404 });
    if (!result.docs?.length) return NextResponse.json({ error: 'Session not found in this organization.' }, { status: 404 });
    return NextResponse.json({ session: result.docs[0] });
  } catch (error) {
    if (isOverlapError(error)) return NextResponse.json({ error: 'That tutor already has a session during this time.' }, { status: 409 });
    if (error instanceof Error) reportRouteError(error);
    const message = error instanceof Error ? error.message : 'Server error';
    const status = error instanceof MembershipDenied || error instanceof CapabilityDenied
      ? error.status
      : message === 'Unauthenticated' ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}


export async function GET(request: NextRequest) {
  try {
    const sessions = await protectedOperation(
      auth,
      request.headers,
      (ctx) => listSessions(ctx, loadSessions),
      /*
        The same wall as the pipeline read beside it: `export` (a lapsed org
        keeps reading its own calendar, doc 05 §2.3) with the role membership
        as the only gate that ever closes.
      */
      {
        requires: 'export',
        requiresMembership: MEMBERSHIP_ROLES,
        telemetry: { op: 'ops.sessions.today', resource: 'sessions', action: 'read' },
      },
    );
    return NextResponse.json({ sessions });
  } catch (error) {
    if (error instanceof Error) reportRouteError(error);
    const message = error instanceof Error ? error.message : 'Server error';
    const status = error instanceof CapabilityDenied || error instanceof MembershipDenied
      ? error.status
      : message === 'Unauthenticated' ? 401
      : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
