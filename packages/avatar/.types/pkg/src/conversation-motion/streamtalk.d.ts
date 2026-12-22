import type { MotionRetargetProfile, SourceMotionSequence, MotionPreparationResult, MotionUseMode } from './index.ts';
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
export declare function parseRetargetedStreamTalkPayload(value: unknown): RetargetedStreamTalkPayload;
export declare function prepareRetargetedStreamTalkMotion(value: unknown, mode?: MotionUseMode): PreparedStreamTalkPayload;
