// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downmixToMono, setTransformersLoaderForTest, transcribeAudioRecording } from './voiceTranscription.client';

describe('voiceTranscription.client', () => {
  beforeEach(() => {
    setTransformersLoaderForTest(async () => ({
      env: { allowLocalModels: true, useBrowserCache: true },
      pipeline: vi.fn(async () => async () => ({ text: '  offline voice prompt  ' })),
    }));
  });

  afterEach(() => {
    setTransformersLoaderForTest(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('downmixes stereo audio channels to mono', () => {
    const ch0 = new Float32Array([1, 0, -1]);
    const ch1 = new Float32Array([0, 1, 1]);

    const mono = downmixToMono({
      numberOfChannels: 2,
      length: 3,
      getChannelData: (idx: number) => (idx === 0 ? ch0 : ch1),
    } as unknown as AudioBuffer);

    expect(Array.from(mono)).toEqual([0.5, 0.5, 0]);
  });

  it('returns error immediately for empty audio blobs', async () => {
    const result = await transcribeAudioRecording(new Blob([], { type: 'audio/webm' }));
    expect(result.text).toBe('');
    expect(result.error).toContain('No audio');
  });

  it('uses /api/transcribe when online and server returns transcribed text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ text: 'create a todo app' })),
    );

    const result = await transcribeAudioRecording(new Blob(['audio-data'], { type: 'audio/webm' }));
    expect(result).toEqual({ text: 'create a todo app', source: 'server' });
  });

  it('falls back to local offline Whisper when /api/transcribe returns unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ text: '', unavailable: true })),
    );

    const mockDecode = vi.fn(async () => ({
      numberOfChannels: 1,
      length: 3200,
      sampleRate: 16000,
      duration: 0.2,
      getChannelData: () => new Float32Array(3200).fill(0.1),
    }));

    vi.stubGlobal(
      'AudioContext',
      class {
        decodeAudioData = mockDecode;
        close = vi.fn(async () => undefined);
      },
    );

    const blob = new Blob(['audio-data'], { type: 'audio/webm' });
    Object.defineProperty(blob, 'arrayBuffer', {
      value: async () => new ArrayBuffer(16),
    });

    const result = await transcribeAudioRecording(blob);
    expect(result).toEqual({ text: 'offline voice prompt', source: 'local-whisper' });
  });
});
