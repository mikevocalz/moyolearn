// Shared native OCR owns one serialized model and retains source-linked candidates.
//
// executorch 1.0 replaced the CRAFT/CRNN `OCRModule` (URI in, axis-aligned boxes
// out) with PP-OCRv6 (`createPaddleOcr`): it takes decoded pixels, not a path,
// and reports an oriented quad plus a per-line confidence. The pixels come from
// Skia, which this package already ships on native; the quad is reduced to its
// axis-aligned box so the evidence and reading-order contracts are unchanged.
// SOT: ./native-ocr-evidence.ts; installed react-native-executorch/src/extensions/cv/tasks/paddleOcr.ts
// SOT-KEYWORDS: read attachment native ocr executorch paddle evidence single-flight cancellation
import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia';
import type { PaddleOcr } from 'react-native-executorch';
import { loadExecutorch } from './executorch-runtime.native.ts';
import { createNativeOcrReader, type NativeOcrDetection, type NativeOcrModel } from './native-ocr-evidence.ts';

let ocr: Promise<PaddleOcr> | undefined;

async function rgbaPixels(uri: string) {
  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
  if (!image) throw new Error('Image decode failed');
  const width = image.width();
  const height = image.height();
  const data = image.readPixels(0, 0, { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!(data instanceof Uint8Array)) throw new Error('Image pixels unavailable');
  return { data, width, height, format: 'rgba' as const, layout: 'hwc' as const };
}

async function loadModel(): Promise<NativeOcrModel> {
  const executorch = loadExecutorch();
  if (!executorch) throw new Error('ExecuTorch unavailable');
  ocr ??= executorch
    .download(executorch.models.ocr.PADDLE.PPOCRV6_SMALL.DEFAULT)
    .then((model) => executorch.createPaddleOcr(model));
  const runner = await ocr.catch((error: unknown) => {
    ocr = undefined; // A failed download or load may succeed on the next attempt.
    throw error;
  });
  return {
    async forward(source: string): Promise<NativeOcrDetection[]> {
      const lines = await runner.recognizeCharacters(await rgbaPixels(source));
      return lines.map(({ text, confidence, quad }) => {
        const box = executorch.cv.boundingBoxOfPoints(quad, 'xyxy');
        return { text, score: confidence, bbox: { x1: box.xmin, y1: box.ymin, x2: box.xmax, y2: box.ymax } };
      });
    },
  };
}

export const readAttachmentEvidence = createNativeOcrReader(loadModel, () => loadExecutorch() !== null);

/** Compatibility projection; callers that review evidence use the structured reader. */
export async function readAttachment(uri: string): Promise<string> {
  return (await readAttachmentEvidence(uri)).text;
}
