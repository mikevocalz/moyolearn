// Turning a child's voice note into text on device via one multilingual Whisper.
//
// One runner for the process. Downloading and loading a model per voice note
// would make a session pay for it repeatedly.
//
// executorch 1.0: `createWhisperSpeechToText` over the multilingual Whisper Tiny
// entry of the model registry replaces `SpeechToTextModule.fromModelName`, and
// `transcribe` now resolves to the text itself. It also requires a language; an
// unknown locale (auto-detection under 0.9) is passed as English, the product's
// default, because 1.0 removed the detect pass.
// SOT: packages/app/features/capture/read-attachment.native.ts
// SOT-KEYWORDS: transcribe native whisper executorch speech to text voice on-device
import type { WhisperSpeechToText } from 'react-native-executorch';
import { decodeAudioData } from 'react-native-audio-api';
import { loadExecutorch } from './executorch-runtime.native.ts';
import { toMono } from './pcm.ts';
import { whisperLanguageForLocale } from './speech-language.ts';

let stt: Promise<WhisperSpeechToText> | undefined;

function whisper(): Promise<WhisperSpeechToText> {
  const executorch = loadExecutorch();
  if (!executorch) return Promise.reject(new Error('ExecuTorch unavailable'));
  stt ??= executorch
    .download(executorch.models.speechToText.WHISPER.TINY.DEFAULT)
    .then((model) => executorch.createWhisperSpeechToText(model));
  return stt.catch((error: unknown) => {
    stt = undefined; // A failed download or load may succeed on the next note.
    throw error;
  });
}

export async function transcribe(uri: string, locale?: string): Promise<string> {
  const language = whisperLanguageForLocale(locale);
  if (language === null) return ''; // Unsupported explicit locale: preserve audio for manual review.
  try {
    const runner = await whisper();
    const text = await runner.transcribe(await waveformFrom(uri), { language: language ?? 'en' });
    return text.trim();
  } catch {
    // Same contract as web: losing the transcript must not lose the note.
    return '';
  }
}

/**
 * Whisper wants raw mono PCM at 16kHz, not a file path.
 *
 * This threw. The throw was deliberate — a named seam beats a silent
 * `new Float32Array()` that returns empty transcripts forever and reads as a
 * model problem — but it meant every voice note on device transcribed to
 * nothing, and `transcribe()` swallows the error by contract, so it failed
 * quietly and looked exactly like a quiet child.
 *
 * `react-native-audio-api` was already a dependency of this package. It is
 * Web Audio on native, so the decode is the same call the browser makes, and
 * passing the target rate resamples during decode rather than after.
 */
const WHISPER_SAMPLE_RATE = 16_000;

async function waveformFrom(uri: string): Promise<Float32Array> {
  const decoded = await decodeAudioData(uri, WHISPER_SAMPLE_RATE);

  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) =>
    decoded.getChannelData(i),
  );
  return toMono(channels);
}
