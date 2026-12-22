import type { MotionRetargetProfile, SourceMotionSequence } from './contracts.ts';
import { prepareConversationMotion } from './retarget.ts';
import type { MotionPreparationResult } from './contracts.ts';
import type { MotionUseMode } from './catalog.ts';

export interface RetargetedStreamTalkPayload {
  readonly schemaVersion: 1;
  readonly profile: MotionRetargetProfile;
  readonly sequence: SourceMotionSequence;
  readonly provenance?: Readonly<Record<string, unknown>>;
  readonly retarget?: Readonly<Record<string, unknown>>;
}

export interface PreparedStreamTalkPayload {
  readonly profile: MotionRetargetProfile;
  readonly sequence: SourceMotionSequence;
  readonly provenance: Readonly<Record<string, unknown>>;
  readonly result: MotionPreparationResult;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(label + ' must be an object');
  }
  return value as Record<string, unknown>;
}

/** Parse and validate the GNM-retarget worker response before it reaches a rig. */
export function parseRetargetedStreamTalkPayload(value: unknown): RetargetedStreamTalkPayload {
  const payload = record(value, 'StreamTalk payload');
  if (payload.schemaVersion !== 1) throw new Error('unsupported motion payload schema version');
  const profile = record(payload.profile, 'retarget profile') as unknown as MotionRetargetProfile;
  const rawSequence = record(payload.sequence, 'motion sequence');
  if (rawSequence.sourceId !== 'streamtalk' || typeof rawSequence.modelVersion !== 'string') {
    throw new Error('motion sequence source/provenance is invalid');
  }
  const track = record(rawSequence.track, 'motion track');
  if (track.fps !== 30 || !Array.isArray(track.joints) || track.joints.length !== 64) {
    throw new Error('retargeted StreamTalk track must be 30 fps with 64 GNM joints');
  }
  const joints = track.joints as unknown[];
  if (joints.some((joint) => typeof joint !== 'string') || new Set(joints).size !== 64) {
    throw new Error('retargeted StreamTalk joint names must be 64 unique strings');
  }
  if (!Array.isArray(track.frames) || track.frames.length < 1) {
    throw new Error('retargeted StreamTalk track has no frames');
  }
  const frames = track.frames as unknown[];
  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index];
    if (!Array.isArray(frame) || frame.length !== 192 ||
        frame.some((entry) => typeof entry !== 'number' || !Number.isFinite(entry))) {
      throw new Error('retargeted StreamTalk frame ' + index + ' must contain 192 finite values');
    }
  }
  const translations = rawSequence.rootTranslations;
  if (translations !== undefined) {
    if (!Array.isArray(translations) || translations.length !== frames.length ||
        translations.some((entry) => !Array.isArray(entry) || entry.length !== 3 ||
          entry.some((coordinate) => typeof coordinate !== 'number' || !Number.isFinite(coordinate)))) {
      throw new Error('retargeted StreamTalk root translations must be finite (frames,3) values');
    }
  }
  if (profile.targetRig !== 'gnm-body-v4' ||
      profile.targetJointOrder.length !== 64 ||
      profile.targetJointOrder.some((joint, index) => joint !== joints[index]) ||
      profile.sourceJointOrder.length !== 64 ||
      profile.sourceJointOrder.some((joint, index) => joint !== joints[index]) ||
      typeof profile.safetySemanticsVerified !== 'boolean' ||
      !(profile.targetGlbSha256 === null || typeof profile.targetGlbSha256 === 'string') ||
      (profile.safetySemanticsVerified && !/^[a-f0-9]{64}$/i.test(profile.targetGlbSha256 ?? ''))) {
    throw new Error('retarget profile does not match the GNM Body v4 sequence');
  }
  return {
    schemaVersion: 1,
    profile,
    sequence: {
      sourceId: 'streamtalk',
      modelVersion: rawSequence.modelVersion,
      track: {
        fps: 30,
        joints: joints as string[],
        frames: frames as number[][],
      },
      ...(translations ? { rootTranslations: translations as [number, number, number][] } : {}),
    },
    ...(payload.provenance && typeof payload.provenance === 'object'
      ? { provenance: payload.provenance as Readonly<Record<string, unknown>> }
      : {}),
    ...(payload.retarget && typeof payload.retarget === 'object'
      ? { retarget: payload.retarget as Readonly<Record<string, unknown>> }
      : {}),
  };
}

/** Apply rights, source/target safety, and retarget-profile checks before playback. */
export function prepareRetargetedStreamTalkMotion(
  value: unknown,
  mode: MotionUseMode = 'research',
): PreparedStreamTalkPayload {
  const parsed = parseRetargetedStreamTalkPayload(value);
  return {
    ...parsed,
    provenance: parsed.provenance ?? {},
    result: prepareConversationMotion(parsed.sequence, parsed.profile, mode),
  };
}
