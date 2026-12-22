/**
 * Rights-aware catalog for Natalie's four conversational-motion sources.
 *
 * A source's code license, checkpoint license, training-data license, and
 * runtime-asset terms are separate. This catalog deliberately fails closed
 * for commercial mode until the complete chain is cleared.
 */
export type MotionSourceId =
  | 'streamtalk'
  | 'trimodal-context'
  | 'pats'
  | 'talking-with-hands';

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

export const CONVERSATION_MOTION_SOURCES: Readonly<Record<MotionSourceId, MotionSourceRecord>> =
  Object.freeze({
    streamtalk: Object.freeze({
      id: 'streamtalk',
      name: 'StreamTalk',
      repository: 'https://github.com/Xiangyue-Zhang/StreamTalk',
      codeLicense: 'MIT',
      checkpointLicense: 'MIT (X-Zhang/StreamTalk Hugging Face model card)',
      dataLicense: 'BEAT2: Apache-2.0; StreamTalk-Inference-Data dataset card is marked other and explicitly retains BEAT2/SMPL-X terms',
      runtimeAssets: Object.freeze([
        'WavLM checkpoint: pin and retain the exact model revision and terms',
        'SMPL-X model/software: noncommercial scientific research license; commercial use requires a separate commercial license',
        'Precomputed StreamTalk inference NPZ: dataset card is marked other; BEAT2 and SMPL-X terms remain applicable',
      ]),
      commercialReadiness: 'noncommercial-only',
      reason:
        'Although StreamTalk code/checkpoint declare MIT and BEAT2 declares Apache-2.0, the official inference path requires the SMPL-X model/software, whose license prohibits commercial products and services without a separate commercial license.'
    }),
    'trimodal-context': Object.freeze({
      id: 'trimodal-context',
      name: 'Gesture Generation from Trimodal Context',
      repository: 'https://github.com/ai4r/Gesture-Generation-from-Trimodal-Context',
      codeLicense: 'ETRI AIR License and Service Agreement; GPL-3.0 for noncommercial use',
      checkpointLicense: null,
      dataLicense: 'TED-derived training corpus: separate source terms must be respected',
      runtimeAssets: Object.freeze(['FastText vectors and Gentle aligner: verify their own terms']),
      commercialReadiness: 'noncommercial-only',
      reason:
        'The repository LICENSE.md states that commercial use of AIR requires an ETRI Technology License Agreement.',
    }),
    pats: Object.freeze({
      id: 'pats',
      name: 'PATS',
      repository: 'https://github.com/chahuja/pats',
      codeLicense: 'Repository code terms must be checked independently',
      checkpointLicense: null,
      dataLicense: 'CC BY-NC 2.0',
      runtimeAssets: Object.freeze([]),
      commercialReadiness: 'noncommercial-only',
      reason: 'The PATS dataset repository declares Creative Commons Attribution-NonCommercial 2.0.',
    }),
    'talking-with-hands': Object.freeze({
      id: 'talking-with-hands',
      name: 'Talking With Hands 16.2M',
      repository: 'https://github.com/facebookresearch/TalkingWithHands32M',
      codeLicense: 'Repository license is CC BY-NC 4.0; do not infer a permissive software license',
      checkpointLicense: null,
      dataLicense: 'CC BY-NC 4.0',
      runtimeAssets: Object.freeze([]),
      commercialReadiness: 'noncommercial-only',
      reason:
        'The archived Meta repository LICENSE grants noncommercial use only. The public GitHub release is also a subset of the paper dataset.',
    }),
  });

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
export function assessMotionSourceUse(
  sourceId: MotionSourceId,
  mode: MotionUseMode,
): MotionSourcePermission {
  const source = CONVERSATION_MOTION_SOURCES[sourceId];
  if (mode === 'research') {
    return {
      allowed: true,
      mode,
      source,
      reason: 'Allowed only for noncommercial research/prototyping, subject to attribution and source terms.',
    };
  }

  const allowed = source.commercialReadiness === 'cleared';
  return {
    allowed,
    mode,
    source,
    reason: allowed
      ? 'The complete source chain is marked commercially cleared.'
      : source.reason,
  };
}
