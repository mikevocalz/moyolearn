import { type MotionUseMode } from './catalog.ts';
import type { MotionPreparationResult, MotionRetargetProfile, SourceMotionSequence } from './contracts.ts';
/**
 * Validates source-space safety, applies explicit semantic joint/basis mapping,
 * then validates the GNM target-space track. One bad frame rejects the entire
 * chunk; callers retain their existing calm-idle fallback.
 */
export declare function prepareConversationMotion(sequence: SourceMotionSequence, profile: MotionRetargetProfile, mode: MotionUseMode): MotionPreparationResult;
