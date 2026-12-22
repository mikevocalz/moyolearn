import type { RigSemantics } from '../safety/gesture-gate.ts';
import type { GestureTrack } from '../speech/track.ts';
import type { MotionSourceId, MotionUseMode } from './catalog.ts';

/** Row-major 3x3 proper rotation matrix mapping one rig's local basis to another. */
export type RotationBasis3 = readonly [
  number, number, number,
  number, number, number,
  number, number, number,
];

export interface MotionJointMapping {
  readonly sourceJoint: string;
  readonly targetJoint: string;
  readonly rotationBasis: RotationBasis3;
}

export interface MotionRetargetProfile {
  readonly id: string;
  readonly sourceRig: string;
  readonly targetRig: 'gnm-body-v4';
  /** Exact source order reported by the provider; never inferred from array length. */
  readonly sourceJointOrder: readonly string[];
  /** Exact 64-control-joint order from the versioned GNM asset manifest. */
  readonly targetJointOrder: readonly string[];
  readonly joints: readonly MotionJointMapping[];
  readonly sourceSafety: RigSemantics;
  readonly targetSafety: RigSemantics;
  /** Required when root translations are present. Source and target units are meters. */
  readonly rootTranslationBasis?: RotationBasis3;
  readonly rootTranslationScale?: number;
}

export interface SourceMotionSequence {
  readonly sourceId: MotionSourceId;
  readonly modelVersion: string;
  readonly track: GestureTrack;
  readonly rootTranslations?: readonly (readonly [number, number, number])[];
}

export interface PreparedMotionSequence {
  readonly sourceId: MotionSourceId;
  readonly modelVersion: string;
  readonly useMode: MotionUseMode;
  readonly targetRig: 'gnm-body-v4';
  readonly track: GestureTrack;
  readonly rootTranslations?: readonly (readonly [number, number, number])[];
}

export type MotionPreparationStage =
  | 'license'
  | 'source-safety'
  | 'retarget'
  | 'target-safety';

export interface MotionPreparationFailure {
  readonly ok: false;
  readonly stage: MotionPreparationStage;
  readonly reason: string;
}

export interface MotionPreparationSuccess {
  readonly ok: true;
  readonly sequence: PreparedMotionSequence;
}

export type MotionPreparationResult = MotionPreparationFailure | MotionPreparationSuccess;
