import assert from 'node:assert/strict';
import test from 'node:test';
import {
  prepareConversationMotion,
} from './retarget.ts';
import type { MotionRetargetProfile, SourceMotionSequence } from './contracts.ts';

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1] as const;
const JOINTS = ['spine', 'left_shoulder', 'right_shoulder', 'head'] as const;
const SAFETY = {
  torsoJoints: ['spine'],
  shoulderJoints: ['left_shoulder', 'right_shoulder'],
  headJoints: ['head'],
  pitchAxis: 0 as const,
  pitchSign: 1 as const,
  jointPitch: {
    spine: { axis: 0 as const, sign: 1 as const },
    spine_1: { axis: 0 as const, sign: 1 as const },
    spine_2: { axis: 0 as const, sign: 1 as const },
    spine_3: { axis: 0 as const, sign: 1 as const },
    left_shoulder: { axis: 0 as const, sign: 1 as const },
    right_shoulder: { axis: 0 as const, sign: 1 as const },
  },
};

const profile: MotionRetargetProfile = {
  id: 'test-profile',
  sourceRig: 'test-source',
  targetRig: 'gnm-body-v4',
  sourceJointOrder: JOINTS,
  targetJointOrder: JOINTS,
  joints: JOINTS.map((joint) => ({
    sourceJoint: joint,
    targetJoint: joint,
    rotationBasis: IDENTITY,
  })),
  sourceSafety: SAFETY,
  targetSafety: SAFETY,
  safetySemanticsVerified: true,
  targetGlbSha256: 'a'.repeat(64),
  rootTranslationBasis: IDENTITY,
  rootTranslationScale: 1,
};

function sequence(overrides: Partial<SourceMotionSequence> = {}): SourceMotionSequence {
  return {
    sourceId: 'streamtalk',
    modelVersion: 'test-checkpoint',
    track: {
      fps: 30,
      joints: [...JOINTS],
      frames: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    },
    rootTranslations: [[0.1, 0.2, 0.3]],
    ...overrides,
  };
}

test('retargets by semantic joint name and preserves the explicit frame rate', () => {
  const result = prepareConversationMotion(sequence(), profile, 'research');
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.sequence.track.joints, [...JOINTS]);
  assert.equal(result.sequence.track.fps, 30);
  assert.deepEqual(result.sequence.rootTranslations, [[0.1, 0.2, 0.3]]);
});

test('applies explicit coordinate-basis and unit transforms to root translation', () => {
  const swapXY = [0, 1, 0, 1, 0, 0, 0, 0, -1] as const;
  const translatedProfile = { ...profile, rootTranslationBasis: swapXY, rootTranslationScale: 100 };
  const result = prepareConversationMotion(sequence(), translatedProfile, 'research');
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.sequence.rootTranslations, [[20, 10, -30]]);
});

test('rejects provider joint order drift instead of mapping by array index', () => {
  const result = prepareConversationMotion(
    sequence({ track: { fps: 30, joints: ['head', ...JOINTS.slice(0, 3)], frames: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]] } }),
    profile,
    'research',
  );
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.stage, 'retarget');
});

test('rejects incomplete target mappings', () => {
  const incomplete = { ...profile, joints: profile.joints.slice(0, 3) };
  const result = prepareConversationMotion(sequence(), incomplete, 'research');
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.stage, 'retarget');
});

test('rejects a non-orthonormal joint basis', () => {
  const invalid = {
    ...profile,
    joints: profile.joints.map((mapping, index) =>
      index === 0 ? { ...mapping, rotationBasis: [2, 0, 0, 0, 1, 0, 0, 0, 1] as const } : mapping,
    ),
  };
  const result = prepareConversationMotion(sequence(), invalid, 'research');
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.stage, 'retarget');
});

test('commercial mode rejects noncommercial or incomplete source rights', () => {
  const result = prepareConversationMotion(sequence(), profile, 'commercial');
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.stage, 'license');
});

test('rejects malformed source frames before retargeting', () => {
  const malformed = sequence({
    track: { fps: 30, joints: [...JOINTS], frames: [[Number.NaN, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]] },
  });
  const result = prepareConversationMotion(malformed, profile, 'research');
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.stage, 'source-safety');
});


test('rejects motion profiles until GNM safety axes are verified against the exported rig', () => {
  const unverified = { ...profile, safetySemanticsVerified: false };
  const result = prepareConversationMotion(sequence(), unverified, 'research');
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.stage, 'retarget');
    assert.match(result.reason, /safety axis and sign have not been verified/);
  }
});
