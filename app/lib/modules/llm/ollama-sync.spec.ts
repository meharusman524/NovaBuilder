import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyOllamaContextLength,
  extractOllamaMaxContextLength,
  parseOllamaModelfileNumCtx,
  readOllamaRuntimeState,
} from './ollama-sync';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Ollama bidirectional context sync helpers', () => {
  it('parses num_ctx from Modelfile parameters and model_info context_length', () => {
    expect(parseOllamaModelfileNumCtx('temperature 0.7\nnum_ctx 24576\nstop <|end|>')).toBe(24576);
    expect(parseOllamaModelfileNumCtx('temperature 0.7')).toBeUndefined();
    expect(
      extractOllamaMaxContextLength({
        'general.architecture': 'qwen3',
        'qwen3.context_length': 40960,
      }),
    ).toBe(40960);
  });

  it('reads active runtime context_length from /api/ps and Modelfile details from /api/show', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/ps')) {
        return Response.json({
          models: [
            {
              name: 'qwen3.5:4b',
              model: 'qwen3.5:4b',
              context_length: 8192,
            },
          ],
        });
      }

      if (url.endsWith('/api/show')) {
        return Response.json({
          parameters: 'num_ctx 16384\ntemperature 0.6',
          model_info: { 'qwen3.context_length': 131072 },
        });
      }

      return new Response(null, { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const state = await readOllamaRuntimeState('http://127.0.0.1:11434/', 'qwen3.5:4b');

    expect(state.reachable).toBe(true);
    expect(state.runtimeNumCtx).toBe(8192);
    expect(state.modelfileNumCtx).toBe(16384);
    expect(state.maxContextLength).toBe(131072);
    expect(state.effectiveNumCtx).toBe(8192);
  });

  it('applies num_ctx to Ollama via /api/generate preload and verifies with /api/ps', async () => {
    let currentCtx = 4096;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/ps')) {
        return Response.json({
          models: [{ name: 'qwen3.5:4b', model: 'qwen3.5:4b', context_length: currentCtx }],
        });
      }

      if (url.endsWith('/api/show')) {
        return Response.json({ parameters: '', model_info: {} });
      }

      if (url.endsWith('/api/generate')) {
        const body = JSON.parse(String(init?.body || '{}'));
        currentCtx = body.options?.num_ctx ?? currentCtx;

        return Response.json({ model: body.model, done: true });
      }

      return new Response(null, { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const result = await applyOllamaContextLength('http://127.0.0.1:11434', 'qwen3.5:4b', 32768);

    expect(result.ok).toBe(true);
    expect(result.appliedNumCtx).toBe(32768);
    expect(result.verifiedNumCtx).toBe(32768);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:11434/api/generate',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          model: 'qwen3.5:4b',
          prompt: '',
          stream: false,
          keep_alive: '30m',
          options: { num_ctx: 32768 },
        }),
      }),
    );
  });
});
