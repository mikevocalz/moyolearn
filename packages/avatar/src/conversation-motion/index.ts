export {
  CONVERSATION_MOTION_SOURCES,
  assessMotionSourceUse,
  type CommercialReadiness,
  type MotionSourceId,
  type MotionSourcePermission,
  type MotionSourceRecord,
  type MotionUseMode,
} from './catalog.ts';
export {
  prepareConversationMotion,
} from './retarget.ts';
export type {
  MotionJointMapping,
  MotionPreparationFailure,
  MotionPreparationResult,
  MotionPreparationStage,
  MotionPreparationSuccess,
  MotionRetargetProfile,
  PreparedMotionSequence,
  RotationBasis3,
  SourceMotionSequence,
} from './contracts.ts';

export { parseRetargetedStreamTalkPayload, prepareRetargetedStreamTalkMotion, type PreparedStreamTalkPayload, type RetargetedStreamTalkPayload } from './streamtalk.ts';
