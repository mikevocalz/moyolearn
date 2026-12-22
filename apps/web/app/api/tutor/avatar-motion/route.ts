// POST /api/tutor/avatar-motion — guardian-consented research motion generation.
import { NextRequest, NextResponse } from 'next/server';
import { protectedOperation, readGuardianConsent } from '@acme/app/server';
import { auth } from '@/lib/auth';
import { consentVerificationStore } from '@/lib/consent.repository';
import { reportRouteError } from '@/lib/report-error';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CONSENT_SCOPE = 'natalie-conversation-motion-research';
const CONSENT_POLICY_VERSION = '2026-12-22';
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

class MotionRouteError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function POST(request: NextRequest) {
  if (process.env.NATALIE_MOTION_RESEARCH_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Natalie motion research is disabled' }, { status: 503 });
  }
  if (process.env.NATALIE_MOTION_USE_MODE !== 'research') {
    return NextResponse.json({ error: 'This motion provider stack is research-only' }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart audio and consentId' }, { status: 400 });
  }
  const audio = form.get('audio');
  const consentId = form.get('consentId');
  if (!(audio instanceof File) || audio.size < 1 || audio.size > MAX_AUDIO_BYTES || !audio.type.startsWith('audio/')) {
    return NextResponse.json({ error: 'A supported audio file under 20 MB is required' }, { status: 400 });
  }
  if (typeof consentId !== 'string' || !/^\d+$/.test(consentId)) {
    return NextResponse.json({ error: 'A verified guardian consentId is required' }, { status: 400 });
  }

  try {
    const result = await protectedOperation(
      auth,
      request.headers,
      async (ctx) => {
        if (ctx.isLearner) throw new MotionRouteError('Only a guardian can authorize research motion processing.', 403);
        const consent = await readGuardianConsent(consentVerificationStore, ctx, consentId);
        if (
          !consent ||
          consent.scope !== CONSENT_SCOPE ||
          consent.policyVersion !== CONSENT_POLICY_VERSION
        ) {
          throw new MotionRouteError('A verified guardian consent for Natalie conversation-motion research is required.', 403);
        }

        const gatewayUrl = process.env.MOTION_GATEWAY_URL?.replace(/\/$/, '');
        const gatewayToken = process.env.MOTION_GATEWAY_TOKEN;
        if (!gatewayUrl || !gatewayToken) {
          throw new MotionRouteError('The internal conversation-motion gateway is not configured.', 503);
        }
        const outgoing = new FormData();
        outgoing.append('audio', audio, audio.name || 'conversation.wav');
        const response = await fetch(gatewayUrl + '/v1/natalie/motion/generate', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + gatewayToken },
          body: outgoing,
          cache: 'no-store',
          signal: AbortSignal.timeout(20 * 60 * 1000),
        });
        if (!response.ok) {
          throw new MotionRouteError('Conversation-motion generation failed (' + response.status + ').', 502);
        }
        return await response.json();
      },
      { telemetry: { op: 'tutor.avatarMotion.generate', resource: 'avatar-motion', action: 'read' } },
    );
    return NextResponse.json(result, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof Error) reportRouteError(error);
    const message = error instanceof Error ? error.message : 'Server error';
    const status = error instanceof MotionRouteError
      ? error.status
      : message === 'Unauthenticated' ? 401 : 500;
    return NextResponse.json({ error: message }, { status, headers: { 'cache-control': 'no-store' } });
  }
}
