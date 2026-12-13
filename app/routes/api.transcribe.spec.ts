import { afterEach, describe, expect, it, vi } from 'vitest';
import { action } from './api.transcribe';

describe('POST /api/transcribe', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns clean unavailable JSON instead of 422 when no transcription provider key is configured', async () => {
    const formData = new FormData();
    formData.append('audio', new Blob(['audio-bytes'], { type: 'audio/webm' }), 'voice.webm');

    const request = new Request('http://localhost:3000/api/transcribe', {
      method: 'POST',
      body: formData,
    });

    const response = await action({ request, params: {}, context: {} } as never);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ text: '', unavailable: true });
  });

  it('uses gemini-2.5-flash when a Google API key is provided', async () => {
    const fetchSpy = vi.fn(async () =>
      Response.json({
        candidates: [{ content: { parts: [{ text: 'build a calculator app' }] } }],
      }),
    );
    vi.stubGlobal('fetch', fetchSpy);

    const formData = new FormData();
    formData.append('audio', new Blob(['audio-bytes'], { type: 'audio/webm' }), 'voice.webm');

    const request = new Request('http://localhost:3000/api/transcribe', {
      method: 'POST',
      headers: {
        'X-Api-Keys': JSON.stringify({ Google: 'AIzaTestKey' }),
      },
      body: formData,
    });

    const response = await action({ request, params: {}, context: {} } as never);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ text: 'build a calculator app' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String((fetchSpy.mock.calls[0] as any)[0])).toContain('gemini-2.5-flash:generateContent');
  });
});
