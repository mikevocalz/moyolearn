// Keep native recognition candidates and uncertainty separate from reviewed evidence.
// SOT: installed react-native-executorch/src/extensions/cv/tasks/paddleOcr.ts; ./reading-order.ts
// SOT-KEYWORDS: native ocr evidence geometry score cancellation queue source preservation
import { readingOrder } from './reading-order.ts';

/**
 * One recognized region as this module keeps it: the text, its axis-aligned box
 * in decoded-image pixels and its score in [0, 1]. executorch 1.0 reports an
 * oriented quad and a per-line confidence; read-attachment.native.ts projects
 * that onto this shape, so the evidence contract does not move with the engine.
 */
export interface NativeOcrDetection {
  text: string;
  score: number;
  bbox: { x1: number; y1: number; x2: number; y2: number };
}

/** What the reader needs from a loaded model: one source in, detections out. */
export interface NativeOcrModel {
  forward(source: string): Promise<NativeOcrDetection[]>;
}

const failureReasons = {
  empty: 'empty',
  failed: 'failed',
  unsupported: 'unsupported',
  cancelled: 'failed',
} as const;

function metadata(source: string) {
  return {
    source,
    engine: 'executorch-ppocrv6' as const,
    engineVersion: '1.0.0' as const,
    model: 'ppocrv6-small' as const,
    language: 'multilingual' as const,
    requiresSourceCheck: true,
    // These boxes refer to the decoder's image, not a verified master transform.
    coordinateSpace: 'executorch-decoded-image-pixels' as const,
    masterTransform: 'unverified' as const,
    scoreGranularity: 'line' as const,
    confidenceMeaning: 'minimum-line-confidence-percent' as const,
  };
}

export function nativeOcrFailure(source: string, status: keyof typeof failureReasons) {
  return {
    ...metadata(source),
    status,
    reason: failureReasons[status],
    text: '',
    detections: [] as NativeOcrDetection[],
    confidence: undefined,
    geometryValid: false,
  };
}

export function nativeOcrEvidence(source: string, input: readonly NativeOcrDetection[]) {
  const detections = input.map((detection) => ({ ...detection, bbox: { ...detection.bbox } }));
  const geometryValid = detections.every(({ bbox }) =>
    Object.values(bbox).every(Number.isFinite) &&
    bbox.x1 >= 0 && bbox.y1 >= 0 && bbox.x2 > bbox.x1 && bbox.y2 > bbox.y1,
  );
  const scoresValid = detections.length > 0 && detections.every(({ score }) =>
    Number.isFinite(score) && score >= 0 && score <= 1,
  );
  // A layout projection is only a review aid. Raw detections remain unchanged.
  const text = geometryValid ? readingOrder(detections) : detections.map((detection) => detection.text).join('\n');
  return {
    ...metadata(source),
    status: text.trim() ? 'recognized' as const : 'empty' as const,
    reason: text.trim() ? 'ok' as const : 'empty' as const,
    text,
    detections,
    confidence: scoresValid ? Math.min(...detections.map(({ score }) => score)) * 100 : undefined,
    geometryValid,
  };
}

/** Serialize the installed singleton; cancellation discards results, not native buffers. */
export function createNativeOcrReader(load: () => Promise<NativeOcrModel>, available: () => boolean) {
  let queue: Promise<void> = Promise.resolve();
  return (source: string, signal?: AbortSignal) => {
    const run = queue.then(async () => {
      if (signal?.aborted) return nativeOcrFailure(source, 'cancelled');
      if (!source.trim() || !available()) return nativeOcrFailure(source, 'unsupported');
      try {
        const model = await load();
        if (signal?.aborted) return nativeOcrFailure(source, 'cancelled');
        const detections = await model.forward(source);
        if (signal?.aborted) return nativeOcrFailure(source, 'cancelled');
        return nativeOcrEvidence(source, detections);
      } catch {
        return nativeOcrFailure(source, signal?.aborted ? 'cancelled' : 'failed');
      }
    });
    queue = run.then(() => {}, () => {});
    return run;
  };
}
