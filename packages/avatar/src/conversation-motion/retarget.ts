import {
  assessMotionSourceUse,
  type MotionUseMode,
} from './catalog.ts';
import type {
  MotionPreparationResult,
  MotionRetargetProfile,
  RotationBasis3,
  SourceMotionSequence,
} from './contracts.ts';
import { gateGestureTrack } from '../safety/gesture-gate.ts';

const BASIS_EPSILON = 1e-3;

function isUnique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

function determinant(m: RotationBasis3): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  );
}

function isProperRotation(m: RotationBasis3): boolean {
  const rows = [
    [m[0], m[1], m[2]],
    [m[3], m[4], m[5]],
    [m[6], m[7], m[8]],
  ];
  for (const row of rows) {
    if (row.some((value) => !Number.isFinite(value))) return false;
  }
  for (let a = 0; a < 3; a += 1) {
    for (let b = 0; b < 3; b += 1) {
      const dot =
        (rows[a]?.[0] ?? 0) * (rows[b]?.[0] ?? 0) +
        (rows[a]?.[1] ?? 0) * (rows[b]?.[1] ?? 0) +
        (rows[a]?.[2] ?? 0) * (rows[b]?.[2] ?? 0);
      const expected = a === b ? 1 : 0;
      if (Math.abs(dot - expected) > BASIS_EPSILON) return false;
    }
  }
  return Math.abs(determinant(m) - 1) <= BASIS_EPSILON;
}

function transformVector(
  basis: RotationBasis3,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  return [
    basis[0] * x + basis[1] * y + basis[2] * z,
    basis[3] * x + basis[4] * y + basis[5] * z,
    basis[6] * x + basis[7] * y + basis[8] * z,
  ];
}

function profileError(profile: MotionRetargetProfile, sequence: SourceMotionSequence): string | null {
  if (!profile.id.trim() || !profile.sourceRig.trim()) return 'retarget profile requires an id and source rig';
  if (profile.safetySemanticsVerified !== true) return 'source/target safety axis and sign have not been verified against the exported GNM rig';
  if (!profile.targetGlbSha256 || !/^[a-f0-9]{64}$/i.test(profile.targetGlbSha256)) return 'verified motion profile is not bound to a valid GNM GLB SHA-256';
  for (const semantics of [profile.sourceSafety, profile.targetSafety]) {
    for (const joint of [...semantics.torsoJoints, ...semantics.shoulderJoints]) {
      const calibrated = semantics.jointPitch?.[joint];
      if (!calibrated || ![0, 1, 2].includes(calibrated.axis) || ![-1, 1].includes(calibrated.sign)) {
        return `verified safety profile is missing a per-joint pitch calibration for '${joint}'`;
      }
    }
  }
  if (profile.targetRig !== 'gnm-body-v4') return 'target rig must be gnm-body-v4';
  if (!isUnique(profile.sourceJointOrder) || !isUnique(profile.targetJointOrder)) {
    return 'source and target joint orders must not contain duplicate names';
  }
  if (sequence.track.joints.length !== profile.sourceJointOrder.length ||
      sequence.track.joints.some((joint, index) => joint !== profile.sourceJointOrder[index])) {
    return 'provider joint order does not exactly match the retarget profile';
  }
  if (!profile.targetJointOrder.length) return 'target joint order is empty';

  const mappedTargets = new Set<string>();
  for (const mapping of profile.joints) {
    if (!profile.sourceJointOrder.includes(mapping.sourceJoint)) {
      return `mapping references unknown source joint '${mapping.sourceJoint}'`;
    }
    if (!profile.targetJointOrder.includes(mapping.targetJoint)) {
      return `mapping references unknown target joint '${mapping.targetJoint}'`;
    }
    if (mappedTargets.has(mapping.targetJoint)) {
      return `target joint '${mapping.targetJoint}' is mapped more than once`;
    }
    if (!isProperRotation(mapping.rotationBasis)) {
      return `joint '${mapping.targetJoint}' has a non-orthonormal or left-handed rotation basis`;
    }
    mappedTargets.add(mapping.targetJoint);
  }
  for (const target of profile.targetJointOrder) {
    if (!mappedTargets.has(target)) return `target joint '${target}' has no semantic source mapping`;
  }

  const sourceSafetyJoints = [
    ...profile.sourceSafety.torsoJoints,
    ...profile.sourceSafety.shoulderJoints,
    ...profile.sourceSafety.headJoints,
  ];
  const targetSafetyJoints = [
    ...profile.targetSafety.torsoJoints,
    ...profile.targetSafety.shoulderJoints,
    ...profile.targetSafety.headJoints,
  ];
  if (sourceSafetyJoints.some((joint) => !profile.sourceJointOrder.includes(joint))) {
    return 'source safety semantics reference a joint absent from the provider skeleton';
  }
  if (targetSafetyJoints.some((joint) => !profile.targetJointOrder.includes(joint))) {
    return 'target safety semantics reference a joint absent from the GNM control rig';
  }

  if (sequence.rootTranslations) {
    if (sequence.rootTranslations.length !== sequence.track.frames.length) {
      return 'root translation count must match motion frame count';
    }
    if (!profile.rootTranslationBasis || !isProperRotation(profile.rootTranslationBasis)) {
      return 'root translations require an explicit proper rotation basis';
    }
    if (!Number.isFinite(profile.rootTranslationScale) || (profile.rootTranslationScale ?? 0) <= 0) {
      return 'root translations require a positive finite unit scale';
    }
    for (const translation of sequence.rootTranslations) {
      if (translation.length !== 3 || translation.some((value) => !Number.isFinite(value))) {
        return 'root translations must contain three finite values per frame';
      }
    }
  }
  return null;
}

/**
 * Validates source-space safety, applies explicit semantic joint/basis mapping,
 * then validates the GNM target-space track. One bad frame rejects the entire
 * chunk; callers retain their existing calm-idle fallback.
 */
export function prepareConversationMotion(
  sequence: SourceMotionSequence,
  profile: MotionRetargetProfile,
  mode: MotionUseMode,
): MotionPreparationResult {
  const permission = assessMotionSourceUse(sequence.sourceId, mode);
  if (!permission.allowed) {
    return { ok: false, stage: 'license', reason: permission.reason };
  }
  if (!sequence.modelVersion.trim()) {
    return { ok: false, stage: 'retarget', reason: 'model version is required for provenance' };
  }

  const invalidProfile = profileError(profile, sequence);
  if (invalidProfile) return { ok: false, stage: 'retarget', reason: invalidProfile };

  const sourceGate = gateGestureTrack(sequence.track, undefined, profile.sourceSafety);
  if (!sourceGate.passed) {
    return {
      ok: false,
      stage: 'source-safety',
      reason: sourceGate.violations[0]?.message ?? 'source motion failed the gesture safety gate',
    };
  }

  const sourceIndex = new Map(sequence.track.joints.map((joint, index) => [joint, index]));
  const mappingByTarget = new Map(profile.joints.map((mapping) => [mapping.targetJoint, mapping]));
  const frames = sequence.track.frames.map((frame) => {
    const targetFrame: number[] = [];
    for (const targetJoint of profile.targetJointOrder) {
      const mapping = mappingByTarget.get(targetJoint);
      if (!mapping) return [];
      const sourceOffset = (sourceIndex.get(mapping.sourceJoint) as number) * 3;
      const transformed = transformVector(
        mapping.rotationBasis,
        frame[sourceOffset] as number,
        frame[sourceOffset + 1] as number,
        frame[sourceOffset + 2] as number,
      );
      targetFrame.push(...transformed);
    }
    return targetFrame;
  });

  const targetTrack = {
    fps: sequence.track.fps,
    joints: [...profile.targetJointOrder],
    frames,
  };
  const targetGate = gateGestureTrack(targetTrack, undefined, profile.targetSafety);
  if (!targetGate.passed) {
    return {
      ok: false,
      stage: 'target-safety',
      reason: targetGate.violations[0]?.message ?? 'retargeted motion failed the GNM safety gate',
    };
  }

  let rootTranslations: readonly (readonly [number, number, number])[] | undefined;
  if (sequence.rootTranslations) {
    const basis = profile.rootTranslationBasis as RotationBasis3;
    const scale = profile.rootTranslationScale as number;
    rootTranslations = sequence.rootTranslations.map(([x, y, z]) => {
      const [tx, ty, tz] = transformVector(basis, x, y, z);
      return [tx * scale, ty * scale, tz * scale] as const;
    });
  }

  return {
    ok: true,
    sequence: {
      sourceId: sequence.sourceId,
      modelVersion: sequence.modelVersion,
      useMode: mode,
      targetRig: 'gnm-body-v4',
      // profileError() above rejects a null or malformed hash.
      targetGlbSha256: profile.targetGlbSha256 as string,
      track: targetTrack,
      ...(rootTranslations ? { rootTranslations } : {}),
    },
  };
}
