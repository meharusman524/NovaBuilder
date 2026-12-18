import { APICallError, jsonSchema, simulateReadableStream, tool, toUIMessageStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamText } from './stream-text';
import { LLMManager } from '~/lib/modules/llm/manager';

afterEach(() => vi.restoreAllMocks());

describe('OpenRouter tool streams', () => {
  it.each([undefined, { require_parameters: false, order: ['private-routing-preference'] }])(
    'forwards routing options and logs only safe diagnostics (%j)',
    async (routing) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const error = new APICallError({
        message: 'Unsupported parameter: private-provider-message',
        url: 'https://provider.example/?key=private-api-key',
        requestBodyValues: { prompt: 'private-user-prompt' },
        responseBody: 'private-provider-body',
        statusCode: 400,
      });
      const model = new MockLanguageModelV4({
        doStream: async () => ({
          stream: simulateReadableStream({ chunks: [{ type: 'error' as const, error }] }),
        }),
      });

      const provider = LLMManager.getInstance().getProvider('OpenRouter')!;
      vi.spyOn(provider, 'getModelInstance').mockReturnValue(model);

      const result = await streamText({
        provider: 'OpenRouter',
        model: provider.staticModels[0].name,
        messages: [{ role: 'user', parts: [{ type: 'text', text: 'private-user-prompt' }] }],
        options: {
          maxRetries: 0,
          tools: {
            project_read_file: tool({
              inputSchema: jsonSchema({ type: 'object', description: 'private-tool-schema' }),
            }),
          },
          ...(routing ? { providerOptions: { openrouter: { provider: routing } } } : {}),
        },
      });

      const chunks = await Array.fromAsync(
        toUIMessageStream({ stream: result.stream, onError: () => 'Safe streamed error' }),
      );
      expect(model.doStreamCalls[0].providerOptions?.openrouter?.provider).toEqual(routing);
      expect(chunks).toContainEqual({ type: 'error', errorText: 'Safe streamed error' });

      const logs = log.mock.calls.flat().join(' ');
      expect(logs).toContain('type=APICallError, status=400, retryable=false, reason=unsupported');
      expect(logs).not.toContain('private-');
      expect(consoleError).not.toHaveBeenCalled();
    },
  );
});

describe('Ollama fast local streaming', () => {
  it('uses lightweight chat prompt, default 4096 num_ctx, and think=false without querying /api/tags', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        model: 'qwen3.5:4b',
        created_at: '2026-11-21T00:00:00Z',
        done: true,
        done_reason: 'stop',
        message: { role: 'assistant', content: 'Fast reply!' },
      }),
    );

    const provider = LLMManager.getInstance().getProvider('Ollama')!;

    const spy = vi.spyOn(provider, 'getDynamicModels').mockImplementation(async () => {
      throw new Error('should not query /api/tags during chat turn');
    });
    const modelSpy = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: 'text-start' as const, id: '1' },
            { type: 'text-delta' as const, id: '1', delta: 'Fast reply!' },
            { type: 'text-end' as const, id: '1' },
            {
              type: 'finish' as const,
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } as any,
            },
          ],
        }),
      }),
    });
    vi.spyOn(provider, 'getModelInstance').mockReturnValue(modelSpy);
    vi.stubGlobal('fetch', fetchMock);

    const result = await streamText({
      provider: 'Ollama',
      model: 'qwen3.5:4b',
      chatMode: 'discuss',
      providerSettings: {
        Ollama: {
          enabled: true,
          ollamaLocalSystemPrompt: true,
        },
      },
      messages: [{ role: 'user', parts: [{ type: 'text', text: '[Model: qwen3.5:4b]\n\n[Provider: Ollama]\n\nhi' }] }],
    });

    await Array.fromAsync(result.textStream);

    expect(spy).not.toHaveBeenCalled();
    expect(modelSpy.doStreamCalls[0].providerOptions?.ollama).toEqual({
      think: false,
      options: { num_ctx: 4096, temperature: 0.2 },
    });

    const systemMsg = modelSpy.doStreamCalls[0].prompt.find((p) => p.role === 'system');
    expect(systemMsg?.content).toContain('helpful, concise AI assistant');
  });
});

describe('Custom OpenAI-compatible provider compatibility', () => {
  it('bounds maxOutputTokens within maxTokenAllowed and forces systemMessageMode=system for custom providers', async () => {
    const capturedParams: any[] = [];

    const modelSpy = new MockLanguageModelV4({
      doStream: async (params) => {
        capturedParams.push(params);

        return {
          stream: simulateReadableStream({
            chunks: [
              { type: 'text-start' as const, id: '1' },
              { type: 'text-delta' as const, id: '1', delta: 'ok' },
              { type: 'text-end' as const, id: '1' },
              {
                type: 'finish' as const,
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } as any,
              },
            ],
          }),
        };
      },
    });

    const manager = LLMManager.getInstance();

    const providerSettings = {
      'free-ai': {
        enabled: true,
        isCustom: true,
        baseUrl: 'https://freeai.example/v1',
        customModels: 'gpt-5-mini',
      },
    };

    const customProvider = manager.getProvider('free-ai', providerSettings)!;
    vi.spyOn(customProvider, 'getModelInstance').mockReturnValue(modelSpy);

    const result = await streamText({
      provider: 'free-ai',
      model: 'gpt-5-mini',
      chatMode: 'discuss',
      providerSettings,
      messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
    });

    await Array.fromAsync(result.textStream);

    expect(capturedParams[0].maxOutputTokens).toBe(4096);
    expect(capturedParams[0].providerOptions?.openai?.systemMessageMode).toBe('system');
  });

  it('recovers from HTTP 400 tool_choice rejection during streamText', async () => {
    let attempts = 0;

    const execute = vi.fn(async () => ({ ok: true }));

    const modelSpy = new MockLanguageModelV4({
      doStream: async (params) => {
        attempts++;

        if (attempts === 1 && params.toolChoice?.type === 'required') {
          throw new APICallError({
            message: 'tool_choice required is not supported for this model',
            url: 'https://freeai.example/v1/chat/completions',
            requestBodyValues: {},
            statusCode: 400,
          });
        }

        return {
          stream: simulateReadableStream({
            chunks: [
              {
                type: 'tool-call' as const,
                toolCallId: 'c1',
                toolName: 'sample_tool',
                input: JSON.stringify({ q: 'hello' }),
              },
              {
                type: 'finish' as const,
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } as any,
              },
            ],
          }),
        };
      },
    });

    const manager = LLMManager.getInstance();

    const providerSettings = {
      'free-ai': {
        enabled: true,
        isCustom: true,
        baseUrl: 'https://freeai.example/v1',
        customModels: 'gpt-4o-mini',
      },
    };

    const customProvider = manager.getProvider('free-ai', providerSettings)!;
    vi.spyOn(customProvider, 'getModelInstance').mockReturnValue(modelSpy);

    const result = await streamText({
      provider: 'free-ai',
      model: 'gpt-4o-mini',
      chatMode: 'discuss',
      providerSettings,
      options: {
        toolChoice: 'required',
        tools: {
          sample_tool: tool({
            inputSchema: jsonSchema({ type: 'object', properties: { q: { type: 'string' } } }),
            execute,
          }),
        },
      },
      messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
    });

    const chunks = await Array.fromAsync(toUIMessageStream({ stream: result.stream }));
    expect(execute).toHaveBeenCalledOnce();
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
    expect(modelSpy.doStreamCalls).toHaveLength(2);
    expect(modelSpy.doStreamCalls[1].toolChoice).toEqual({ type: 'auto' });
  });
});
