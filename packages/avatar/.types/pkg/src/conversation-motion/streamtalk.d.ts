import type { MotionRetargetProfile, SourceMotionSequence } from './contracts.ts';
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
/** Parse and validate the GNM-retarget worker response before it reaches a rig. */
export declare function parseRetargetedStreamTalkPayload(value: unknown): RetargetedStreamTalkPayload;
/** Apply rights, source/target safety, and retarget-profile checks before playback. */
export declare function prepareRetargetedStreamTalkMotion(value: unknown, mode?: MotionUseMode): PreparedStreamTalkPayload;
