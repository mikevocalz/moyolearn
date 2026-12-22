import type { RigSemantics } from '../safety/gesture-gate.ts';
import type { GestureTrack } from '../speech/track.ts';
import type { MotionSourceId, MotionUseMode } from './catalog.ts';
export type RotationBasis3 = readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number
];
export interface MotionJointMapping {
    readonly sourceJoint: string;
    readonly targetJoint: string;
    /** Proper rotation mapping source-local axes into target-local axes. */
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
    /** False until the pitch axis/sign have been verified against the exported GLB. */
    readonly safetySemanticsVerified: boolean;
    /** SHA-256 of the exact exported GNM GLB used for calibration. */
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
