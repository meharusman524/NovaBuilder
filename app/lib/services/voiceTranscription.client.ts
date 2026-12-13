import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import { providersStore } from '~/lib/stores/settings';

export type VoiceTranscriptionSource = 'server' | 'local-whisper';

export interface VoiceTranscriptionResult {
  text: string;
  source?: VoiceTranscriptionSource;
  error?: string;
}

type AsrPipeline = (
  audio: Float32Array,
  options?: {
    chunk_length_s?: number;
    stride_length_s?: number;
    return_timestamps?: boolean;
  },
) => Promise<{ text?: string } | Array<{ text?: string }>>;

const LOCAL_WHISPER_MODEL = 'Xenova/whisper-tiny';
const TARGET_SAMPLE_RATE = 16000;
const TRANSFORMERS_CDN_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js';

type TransformersModule = {
  pipeline: (
    task: string,
    model: string,
    options?: { dtype?: string; local_files_only?: boolean },
  ) => Promise<AsrPipeline>;
  env: {
    allowLocalModels: boolean;
    useBrowserCache: boolean;
  };
};

let whisperPipelinePromise: Promise<AsrPipeline> | null = null;
let customTransformersLoader: (() => Promise<TransformersModule>) | null = null;

export function setTransformersLoaderForTest(loader: (() => Promise<TransformersModule>) | null): void {
  customTransformersLoader = loader;
  whisperPipelinePromise = null;
}

async function loadTransformersModule(): Promise<TransformersModule> {
  if (customTransformersLoader) {
    return customTransformersLoader();
  }

  return (await import(/* @vite-ignore */ TRANSFORMERS_CDN_URL)) as unknown as TransformersModule;
}

async function createWhisperPipeline(options?: {
  localFilesOnly?: boolean;
  onStatus?: (message: string) => void;
}): Promise<AsrPipeline> {
  if (whisperPipelinePromise) {
    return whisperPipelinePromise;
  }

  const loadingPromise = (async () => {
    options?.onStatus?.('Preparing offline voice model...');

    const { pipeline, env } = await loadTransformersModule();
    env.allowLocalModels = false;
    env.useBrowserCache = true;

    const loadPipeline = (localOnly: boolean) =>
      pipeline('automatic-speech-recognition', LOCAL_WHISPER_MODEL, {
        dtype: 'q8',
        local_files_only: localOnly,
      });

    if (options?.localFilesOnly) {
      return await loadPipeline(true);
    }

    try {
      return await loadPipeline(false);
    } catch (networkErr) {
      // If CDN fetch failed (e.g. sudden offline state), try cached model weights before failing.
      try {
        return await loadPipeline(true);
      } catch {
        throw networkErr;
      }
    }
  })();

  whisperPipelinePromise = loadingPromise;

  try {
    return await loadingPromise;
  } catch (error) {
    whisperPipelinePromise = null;
    throw error;
  }
}

export function preloadLocalWhisper(): void {
  if (typeof window === 'undefined') {
    return;
  }

  void createWhisperPipeline({
    localFilesOnly: typeof navigator !== 'undefined' && navigator.onLine === false,
  }).catch(() => {
    // Best-effort background warmup; surfaced only when user relies on fallback transcription.
  });
}

export function downmixToMono(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels === 1) {
    return buffer.getChannelData(0);
  }

  const length = buffer.length;
  const mono = new Float32Array(length);

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const channelData = buffer.getChannelData(ch);

    for (let i = 0; i < length; i++) {
      mono[i] += channelData[i] / buffer.numberOfChannels;
    }
  }

  return mono;
}

export async function decodeAudioBlobToMono16kHz(audioBlob: Blob): Promise<Float32Array> {
  const audioContextCtor =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!audioContextCtor) {
    throw new Error('Web Audio API is not available in this browser');
  }

  const audioCtx = new audioContextCtor({ sampleRate: TARGET_SAMPLE_RATE });

  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    const mono = downmixToMono(decoded);

    if (decoded.sampleRate === TARGET_SAMPLE_RATE) {
      return mono;
    }

    if (typeof OfflineAudioContext !== 'undefined') {
      const targetLength = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
      const offlineCtx = new OfflineAudioContext(1, targetLength, TARGET_SAMPLE_RATE);
      const buffer = offlineCtx.createBuffer(1, mono.length, decoded.sampleRate);
      buffer.copyToChannel(new Float32Array(mono), 0);

      const source = offlineCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(offlineCtx.destination);
      source.start(0);

      const rendered = await offlineCtx.startRendering();

      return rendered.getChannelData(0);
    }

    // Simple linear resampling fallback if OfflineAudioContext is unavailable
    const ratio = decoded.sampleRate / TARGET_SAMPLE_RATE;
    const newLength = Math.max(1, Math.round(mono.length / ratio));
    const resampled = new Float32Array(newLength);

    for (let i = 0; i < newLength; i++) {
      const idx = Math.min(mono.length - 1, Math.round(i * ratio));
      resampled[i] = mono[idx];
    }

    return resampled;
  } finally {
    try {
      await audioCtx.close();
    } catch {
      // ignore close failures
    }
  }
}

export async function transcribeWithServer(audioBlob: Blob): Promise<string | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  const keys = getApiKeysFromCookies();

  const providerSettings = Object.fromEntries(
    Object.entries(providersStore.get()).map(([name, entry]) => [name, entry.settings]),
  );

  const formData = new FormData();
  formData.append('audio', audioBlob, 'voice.webm');

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 12000) : undefined;

  try {
    const response = await fetch('/api/transcribe', {
      method: 'POST',
      headers: {
        'X-Api-Keys': JSON.stringify(keys),
        'X-Provider-Settings': JSON.stringify(providerSettings),
      },
      body: formData,
      signal: controller?.signal,
    });

    const contentType = response.headers.get('content-type') || '';

    if (!response.ok || !contentType.includes('application/json')) {
      return null;
    }

    const data = (await response.json()) as { text?: string };
    const text = data.text?.trim();

    return text || null;
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

export async function transcribeWithLocalWhisper(
  audioBlob: Blob,
  options?: { onStatus?: (message: string) => void },
): Promise<string> {
  const audioSamples = await decodeAudioBlobToMono16kHz(audioBlob);

  // Skip empty/silent micro-clips
  if (audioSamples.length < 1600) {
    return '';
  }

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  const transcriber = await createWhisperPipeline({
    localFilesOnly: isOffline,
    onStatus: options?.onStatus,
  });

  options?.onStatus?.('Transcribing voice locally...');

  const output = await transcriber(audioSamples, {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: false,
  });

  const rawText = Array.isArray(output) ? output.map((part) => part.text || '').join(' ') : output?.text || '';

  return rawText.trim();
}

export async function transcribeAudioRecording(
  audioBlob: Blob,
  options?: { onStatus?: (message: string) => void },
): Promise<VoiceTranscriptionResult> {
  if (!audioBlob || audioBlob.size === 0) {
    return { text: '', error: 'No audio was captured. Please speak closer to your microphone.' };
  }

  // 1. Try server transcription when online (uses cookie or server-side keys if configured)
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    try {
      const serverText = await transcribeWithServer(audioBlob);

      if (serverText) {
        return { text: serverText, source: 'server' };
      }
    } catch {
      // Fall through cleanly to local browser Whisper
    }
  }

  // 2. Local in-browser Whisper fallback (works offline once cached, zero API keys required)
  try {
    const localText = await transcribeWithLocalWhisper(audioBlob, options);

    if (localText) {
      return { text: localText, source: 'local-whisper' };
    }

    return { text: '', error: 'No speech detected in recording. Please try speaking again.' };
  } catch (err) {
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

    if (isOffline) {
      return {
        text: '',
        error: 'Offline voice model is not cached yet. Connect once to download it (~40 MB), then it works offline.',
      };
    }

    const message = err instanceof Error ? err.message : 'Voice transcription failed';

    return { text: '', error: message };
  }
}

export function getPreferredMediaMimeType(): string {
  if (typeof MediaRecorder === 'undefined') {
    return '';
  }

  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}
