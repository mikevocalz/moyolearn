import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const TOKEN_TTL_MS = 5 * 60 * 1000;

function secret(): string {
  return process.env.VOICE_MOTION_TOKEN_SECRET ?? '';
}

/** Sign only server-generated Natalie TTS bytes; the client cannot substitute learner audio. */
export function signVoiceMotionAudio(audio: Uint8Array, now = Date.now()): string | null {
  const key = secret();
  if (!key) return null;
  const expiresAt = now + TOKEN_TTL_MS;
  const digest = createHash('sha256').update(audio).digest('hex');
  const payload = expiresAt + '.' + digest;
  const signature = createHmac('sha256', key).update(payload).digest('base64url');
  return payload + '.' + signature;
}

export function verifyVoiceMotionAudio(
  audio: Uint8Array,
  token: string | null,
  now = Date.now(),
): boolean {
  const key = secret();
  if (!key || !token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const expiresAt = Number(parts[0]);
  if (!Number.isSafeInteger(expiresAt) || expiresAt < now || expiresAt > now + TOKEN_TTL_MS) return false;
  const digest = createHash('sha256').update(audio).digest('hex');
  if (digest !== parts[1]) return false;
  const payload = expiresAt + '.' + digest;
  const expected = createHmac('sha256', key).update(payload).digest();
  let supplied: Buffer;
  try {
    supplied = Buffer.from(parts[2] ?? '', 'base64url');
  } catch {
    return false;
  }
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
