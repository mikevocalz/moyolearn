/**
 * Rights-aware catalog for Natalie's four conversational-motion sources.
 *
 * A source's code license, checkpoint license, training-data license, and
 * runtime-asset terms are separate. This catalog deliberately fails closed
 * for commercial mode until the complete chain is cleared.
 */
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
export declare const CONVERSATION_MOTION_SOURCES: Readonly<Record<MotionSourceId, MotionSourceRecord>>;
export interface MotionSourcePermission {
    readonly allowed: boolean;
    readonly mode: MotionUseMode;
    readonly source: MotionSourceRecord;
    readonly reason: string;
}
/**
 * Research mode is explicitly noncommercial. Commercial mode accepts only a
 * source whose complete code/data/checkpoint/dependency chain is cleared.
 */
export declare function assessMotionSourceUse(sourceId: MotionSourceId, mode: MotionUseMode): MotionSourcePermission;
