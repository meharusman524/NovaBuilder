import { generateText } from 'ai';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OllamaProvider from './ollama';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Ollama provider', () => {
  it('uses the Docker host for loopback model endpoints without changing the port (8b58c7a, 49c7129)', async () => {
    vi.stubEnv('RUNNING_IN_DOCKER', undefined);
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('localhost', '127.0.0.1'),
        fc.integer({ min: 1024, max: 65_535 }),
        async (loopback, port) => {
          const fetchMock = vi.fn(async () => Response.json({ models: [] }));
          vi.stubGlobal('fetch', fetchMock);
          await new OllamaProvider().getDynamicModels(
            {},
            { baseUrl: `http://${loopback}:${port}/` },
            { RUNNING_IN_DOCKER: 'true' },
          );

          expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`http://host.docker.internal:${port}/api/tags`, {
            signal: expect.any(AbortSignal),
          });
        },
      ),
    );
  });

  it('resolves the same default or saved endpoint for server-side discovery and chat (9e99195, 61c2a8b)', async () => {
    const savedPort = fc.option(fc.integer({ min: 1024, max: 65_535 }), { nil: undefined });
    vi.stubEnv('OLLAMA_API_BASE_URL', undefined);

    await fc.assert(
      fc.asyncProperty(savedPort, async (port) => {
        const baseUrl = port === undefined ? 'http://127.0.0.1:11434' : `http://ollama.local:${port}`;
        const settings = port === undefined ? undefined : { baseUrl };

        const fetchMock = vi.fn(async (url: string) =>
          url.endsWith('/tags')
            ? Response.json({ models: [] })
            : Response.json({
                model: 'example',
                created_at: '2026-11-21T00:00:00Z',
                done: true,
                done_reason: 'stop',
                message: { role: 'assistant', content: 'Hello' },
              }),
        );
        vi.stubGlobal('fetch', fetchMock);

        const provider = new OllamaProvider();

        await provider.getDynamicModels({}, settings);
        await generateText({
          model: provider.getModelInstance({ model: 'example', providerSettings: settings && { Ollama: settings } }),
          prompt: 'Say hello.',
          maxRetries: 0,
        });

        expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`${baseUrl}/api/tags`, `${baseUrl}/api/chat`]);
      }),
      { examples: [[undefined]], numRuns: 30 },
    );
  });

  it.each([
    { setting: undefined, envKey: 'DEFAULT_NUM_CTX' as const, expected: 4096 },
    { setting: '24576', envKey: 'DEFAULT_NUM_CTX' as const, expected: 24_576 },
    { setting: '32768', envKey: 'OLLAMA_CONTEXT_LENGTH' as const, expected: 32_768 },
  ])(
    'sends num_ctx=$expected ($envKey), keep_alive, and preserves runtime options',
    async ({ setting, envKey, expected }) => {
      vi.stubEnv('DEFAULT_NUM_CTX', undefined);
      vi.stubEnv('OLLAMA_CONTEXT_LENGTH', undefined);
      vi.stubEnv(envKey, setting);

      const fetchMock = vi.fn().mockResolvedValue(
        Response.json({
          model: 'example',
          created_at: '2026-11-21T00:00:00Z',
          done: true,
          done_reason: 'stop',
          message: { role: 'assistant', content: 'Hello' },
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      await generateText({
        model: new OllamaProvider().getModelInstance({ model: 'example' }),
        prompt: 'Say hello.',
        providerOptions: { ollama: { options: { temperature: 0 } } },
      });

      const [url, request] = fetchMock.mock.calls[0];
      const body = JSON.parse(request.body);
      expect(url).toBe('http://127.0.0.1:11434/api/chat');
      expect(body.options).toEqual({ num_ctx: expected, temperature: 0 });
      expect(body.keep_alive).toBe('30m');
      expect(body.think).toBe(false);
    },
  );

  it('uses the local Ollama URL when no URL is saved in settings or the environment', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        models: [
          {
            name: 'qwen3.5:9b',
            details: { parameter_size: '9B' },
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const models = await new OllamaProvider().getDynamicModels();

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:11434/api/tags',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(models).toEqual([
      {
        name: 'qwen3.5:9b',
        label: 'qwen3.5:9b (9B)',
        provider: 'Ollama',
        maxTokenAllowed: 32000,
      },
    ]);
  });

  it('uses a saved custom URL instead of the default', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ models: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await new OllamaProvider().getDynamicModels({}, { baseUrl: 'http://ollama.local:11434' });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://ollama.local:11434/api/tags',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it.each([
    { ollamaNumCtx: undefined, ollamaThink: undefined, expectedCtx: 4096, expectedThink: false },
    { ollamaNumCtx: 8192, ollamaThink: false, expectedCtx: 8192, expectedThink: false },
    { ollamaNumCtx: 12288, ollamaThink: true, expectedCtx: 12_288, expectedThink: true },
    { ollamaNumCtx: 16384, ollamaThink: undefined, expectedCtx: 16_384, expectedThink: false },
    { ollamaNumCtx: 32768, ollamaThink: undefined, expectedCtx: 32_768, expectedThink: false },
  ])(
    'sends num_ctx=$expectedCtx, think=$expectedThink, and temperature=0.2 in Ollama options',
    async ({ ollamaNumCtx, ollamaThink, expectedCtx, expectedThink }) => {
      const fetchMock = vi.fn().mockResolvedValue(
        Response.json({
          model: 'qwen3.5:4b',
          created_at: '2026-11-21T00:00:00Z',
          done: true,
          done_reason: 'stop',
          message: { role: 'assistant', content: 'Hello' },
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      await generateText({
        model: new OllamaProvider().getModelInstance({
          model: 'qwen3.5:4b',
          providerSettings: {
            Ollama: {
              enabled: true,
              ...(ollamaNumCtx !== undefined ? { ollamaNumCtx } : {}),
              ...(ollamaThink !== undefined ? { ollamaThink } : {}),
            },
          },
        }),
        prompt: 'Say hello.',
      });

      const [, request] = fetchMock.mock.calls[0];
      const body = JSON.parse(request.body);
      expect(body.options).toEqual({ num_ctx: expectedCtx, temperature: 0.2 });
      expect(body.think).toBe(expectedThink);
      expect(body.keep_alive).toBe('30m');
    },
  );
});
