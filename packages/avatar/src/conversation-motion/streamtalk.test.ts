import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseRetargetedStreamTalkPayload,
  prepareRetargetedStreamTalkMotion,
} from './streamtalk.ts';

const joints = [
  'hips', 'spine_1', 'spine_2', 'spine_3', 'neck', 'head', 'left_eye', 'right_eye',
  'left_shoulder', 'left_arm', 'left_elbow', 'left_hand',
  ...Array.from({ length: 40 }, (_, index) => 'finger_joint_' + index),
  'right_shoulder', 'right_arm', 'right_elbow', 'right_hand',
  'left_leg', 'left_knee', 'left_foot', 'left_toe_base',
  'right_leg', 'right_knee', 'right_foot', 'right_toe_base',
];
const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1] as const;

function payload() {
  const safety = {
    torsoJoints: ['spine_1', 'spine_2', 'spine_3'],
    shoulderJoints: ['left_shoulder', 'right_shoulder'],
    headJoints: ['neck', 'head'],
    pitchAxis: 0 as const,
    pitchSign: 1 as const,
  };
  return {
    schemaVersion: 1,
    profile: {
      id: 'fixture-profile',
      sourceRig: 'gnm-body-v4-bone-aligned',
      targetRig: 'gnm-body-v4' as const,
      sourceJointOrder: joints,
      targetJointOrder: joints,
      joints: joints.map((name) => ({ sourceJoint: name, targetJoint: name, rotationBasis: identity })),
      sourceSafety: safety,
      targetSafety: safety,
      safetySemanticsVerified: false,
      targetGlbSha256: null,
      rootTranslationBasis: identity,
      rootTranslationScale: 1,
    },
    sequence: {
      sourceId: 'streamtalk' as const,
      modelVersion: 'streamtalk-fixture',
      track: { fps: 30, joints, frames: [Array(192).fill(0)] },
      rootTranslations: [[0, 0, 0]],
    },
    provenance: { checkpointSha256: 'fixture' },
  };
}

test('parses a valid retargeted payload but preserves unverified safety status', () => {
  const parsed = parseRetargetedStreamTalkPayload(payload());
  assert.equal(parsed.sequence.track.joints.length, 64);
  assert.equal(parsed.profile.safetySemanticsVerified, false);
  const prepared = prepareRetargetedStreamTalkMotion(payload(), 'research');
  assert.equal(prepared.result.ok, false);
  if (!prepared.result.ok) {
    assert.equal(prepared.result.stage, 'retarget');
    assert.match(prepared.result.reason, /safety axis and sign have not been verified/);
  }
});

test('commercial use is rejected before any motion is prepared', () => {
  const prepared = prepareRetargetedStreamTalkMotion(payload(), 'commercial');
  assert.equal(prepared.result.ok, false);
  if (!prepared.result.ok) assert.equal(prepared.result.stage, 'license');
});

test('rejects ragged frames and non-finite pose values', () => {
  const invalid = payload();
  invalid.sequence.track.frames = [Array(191).fill(0)];
  assert.throws(() => parseRetargetedStreamTalkPayload(invalid), /192 finite values/);
  const nonFinite = payload();
  nonFinite.sequence.track.frames = [Array(192).fill(0).map((value, index) => index === 12 ? Number.NaN : value)];
  assert.throws(() => parseRetargetedStreamTalkPayload(nonFinite), /192 finite values/);
});

test('rejects changed GNM joint order', () => {
  const invalid = payload();
  invalid.sequence.track.joints = [...joints].reverse();
  assert.throws(() => parseRetargetedStreamTalkPayload(invalid), /does not match the GNM Body v4 sequence/);
});
