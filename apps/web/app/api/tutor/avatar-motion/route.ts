// POST /api/tutor/avatar-motion — retarget a signed, server-generated Natalie TTS clip.
import { NextRequest, NextResponse } from 'next/server';
import { protectedOperation } from '@acme/app/server';
import { auth } from '@/lib/auth';
import { reportRouteError } from '@/lib/report-error';
import { verifyVoiceMotionAudio } from '@/lib/voice-motion-token';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

class MotionRouteError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function POST(request: NextRequest) {
  if (
    process.env.NATALIE_MOTION_RESEARCH_ENABLED !== 'true' ||
    process.env.NATALIE_MOTION_USE_MODE !== 'research'
  ) {
    return NextResponse.json({ error: 'Natalie motion research is disabled' }, { status: 503 });
  }
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.startsWith('audio/')) {
    return NextResponse.json({ error: 'Expected server-generated audio bytes' }, { status: 415 });
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await request.arrayBuffer());
  } catch {
    return NextResponse.json({ error: 'Could not read audio bytes' }, { status: 400 });
  }
  if (bytes.length < 1 || bytes.length > MAX_AUDIO_BYTES) {
    return NextResponse.json({ error: 'Audio is empty or exceeds the 20 MB limit' }, { status: 413 });
  }
  const token = request.headers.get('x-natalie-motion-token');

  try {
    const result = await protectedOperation(auth, request.headers, async () => {
      if (!verifyVoiceMotionAudio(bytes, token)) {
        throw new MotionRouteError('Audio is not a valid, unexpired server-generated Natalie utterance.', 403);
      }
      const gatewayUrl = process.env.MOTION_GATEWAY_URL?.replace(/\/$/, '');
      const gatewayToken = process.env.MOTION_GATEWAY_TOKEN;
      if (!gatewayUrl || !gatewayToken) {
        throw new MotionRouteError('The internal conversation-motion gateway is not configured.', 503);
      }
      const outgoing = new FormData();
      outgoing.append('audio', new Blob([Buffer.from(bytes)], { type: contentType }), 'natalie-voice.audio');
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
    });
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
