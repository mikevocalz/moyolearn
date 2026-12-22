import assert from 'node:assert/strict';
import test from 'node:test';
import { signVoiceMotionAudio, verifyVoiceMotionAudio } from './voice-motion-token.ts';

test('signs and verifies the exact generated audio bytes', () => {
  const previous = process.env.VOICE_MOTION_TOKEN_SECRET;
  process.env.VOICE_MOTION_TOKEN_SECRET = 'test-only-secret';
  try {
    const audio = new Uint8Array([1, 2, 3, 4]);
    const token = signVoiceMotionAudio(audio, 1_000);
    assert.ok(token);
    assert.equal(verifyVoiceMotionAudio(audio, token, 1_001), true);
    assert.equal(verifyVoiceMotionAudio(new Uint8Array([1, 2, 3, 5]), token, 1_001), false);
    assert.equal(verifyVoiceMotionAudio(audio, token, 301_001), false);
  } finally {
    if (previous === undefined) delete process.env.VOICE_MOTION_TOKEN_SECRET;
    else process.env.VOICE_MOTION_TOKEN_SECRET = previous;
  }
});

test('fails closed when the signing secret is absent', () => {
  const previous = process.env.VOICE_MOTION_TOKEN_SECRET;
  delete process.env.VOICE_MOTION_TOKEN_SECRET;
  try {
    const audio = new Uint8Array([1, 2, 3]);
    assert.equal(signVoiceMotionAudio(audio), null);
    assert.equal(verifyVoiceMotionAudio(audio, '0.deadbeef.signature'), false);
  } finally {
    if (previous !== undefined) process.env.VOICE_MOTION_TOKEN_SECRET = previous;
  }
});
