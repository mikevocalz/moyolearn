import type { RigSemantics } from '../safety/gesture-gate.ts';
import type { GestureTrack } from '../speech/track.ts';

export type MotionSourceId = 'streamtalk' | 'trimodal-context' | 'pats' | 'talking-with-hands';
export type MotionUseMode = 'research' | 'commercial';
export type CommercialReadiness = 'cleared' | 'review-required' | 'noncommercial-only';

export interface MotionSourceRecord {
  readonly id: MotionSourceId;
  readonly name: string;
  readonly repository: string;
  readonly codeLicense: string;
  readonly checkpointLicense: string | null;
  readonly dataLicense: string;
  readonly runtimeAssets: readonly string[];
  readonly commercialReadiness: CommercialReadiness;
  readonly reason: string;
}
export interface MotionSourcePermission {
  readonly allowed: boolean;
  readonly mode: MotionUseMode;
  readonly source: MotionSourceRecord;
  readonly reason: string;
}
export declare const CONVERSATION_MOTION_SOURCES: Readonly<Record<MotionSourceId, MotionSourceRecord>>;
export declare function assessMotionSourceUse(sourceId: MotionSourceId, mode: MotionUseMode): MotionSourcePermission;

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
  readonly sourceJointOrder: readonly string[];
  readonly targetJointOrder: readonly string[];
  readonly joints: readonly MotionJointMapping[];
  readonly sourceSafety: RigSemantics;
  readonly targetSafety: RigSemantics;
  readonly safetySemanticsVerified: boolean;
  readonly targetGlbSha256: string | null;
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
  readonly targetGlbSha256: string;
  readonly track: GestureTrack;
  readonly rootTranslations?: readonly (readonly [number, number, number])[];
}
export type MotionPreparationStage = 'license' | 'source-safety' | 'retarget' | 'target-safety';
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
export declare function prepareConversationMotion(
  sequence: SourceMotionSequence,
  profile: MotionRetargetProfile,
  mode: MotionUseMode,
): MotionPreparationResult;

export { parseRetargetedStreamTalkPayload, prepareRetargetedStreamTalkMotion, type PreparedStreamTalkPayload, type RetargetedStreamTalkPayload } from './streamtalk.ts';
