import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { action as providerHealthAction } from './api.provider-health';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { LLMManager } from '~/lib/modules/llm/manager';
import OpenAILikeProvider from '~/lib/modules/llm/providers/openai-like';
import TogetherProvider from '~/lib/modules/llm/providers/together';

let server: http.Server;
let baseUrl: string;
let return404ForModels = false;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = req.url || '/';

    if (url === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'llama3.2:latest' }] }));

      return;
    }

    if (url === '/api/version') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ version: '0.5.0' }));

      return;
    }

    const auth = req.headers.authorization;

    if (auth !== 'Bearer valid-secret-key') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Invalid API key' } }));

      return;
    }

    if (url.endsWith('/models')) {
      if (return404ForModels) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));

        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'custom-model-1' }, { id: 'custom-model-2' }] }));

      return;
    }

    if (url.endsWith('/chat/completions') && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'chatcmpl-test',
          choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
        }),
      );

      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();

      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }

      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

async function callHealthRoute(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const response = await providerHealthAction({
    request: new Request('http://localhost:3000/api/provider-health', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    context: { clientAddress: '127.0.0.1', cloudflare: { env: {} } },
    params: {},
  } as never);

  return {
    status: response.status,
    json: (await response.json()) as Record<string, any>,
  };
}

describe('POST /api/provider-health & provider backend fixes', () => {
  it('returns neutral unconfigured status for cloud provider without key', async () => {
    const res = await callHealthRoute({ provider: 'OpenAI' });
    expect(res.status).toBe(200);
    expect(res.json.status).toBe('unconfigured');
    expect(res.json.color).toBe('neutral');
    expect(res.json.ok).toBe(false);
  });

  it('returns neutral unconfigured status for OpenAILike without baseUrl', async () => {
    const res = await callHealthRoute({ provider: 'OpenAILike' });
    expect(res.status).toBe(200);
    expect(res.json.status).toBe('unconfigured');
    expect(res.json.color).toBe('neutral');
  });

  it('blocks cloud metadata URLs with red error status', async () => {
    const res = await callHealthRoute({
      provider: 'OpenAILike',
      baseUrl: 'http://169.254.169.254/latest/meta-data',
    });
    expect(res.status).toBe(200);
    expect(res.json.status).toBe('error');
    expect(res.json.color).toBe('red');
  });

  it('returns red 401 error when custom endpoint rejects API key', async () => {
    const res = await callHealthRoute(
      {
        provider: 'my-custom-api',
        baseUrl: `${baseUrl}/v1/chat/completions`,
        apiKey: 'wrong-key',
      },
      {
        'X-Provider-Settings': JSON.stringify({
          'my-custom-api': { enabled: true, isCustom: true, displayName: 'My Custom', baseUrl: `${baseUrl}/v1` },
        }),
      },
    );
    expect(res.status).toBe(200);
    expect(res.json.status).toBe('error');
    expect(res.json.color).toBe('red');
    expect(res.json.httpStatus).toBe(401);
  });

  it('returns green connected status when custom provider verifies /models cleanly', async () => {
    return404ForModels = false;

    const res = await callHealthRoute(
      {
        provider: 'my-custom-api',
        baseUrl: `${baseUrl}/v1/chat/completions`,
        apiKey: 'valid-secret-key',
      },
      {
        'X-Provider-Settings': JSON.stringify({
          'my-custom-api': { enabled: true, isCustom: true, displayName: 'My Custom', baseUrl: `${baseUrl}/v1` },
        }),
      },
    );
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.status).toBe('connected');
    expect(res.json.color).toBe('green');
    expect(res.json.modelsCount).toBe(2);
    expect(res.json.models).toEqual(['custom-model-1', 'custom-model-2']);
  });

  it('falls back to /chat/completions probe when /models returns 404 and custom model is set', async () => {
    return404ForModels = true;

    try {
      const res = await callHealthRoute(
        {
          provider: 'my-custom-api',
          baseUrl: `${baseUrl}/v1`,
          apiKey: 'valid-secret-key',
          customModels: 'fallback-gpt',
        },
        {
          'X-Provider-Settings': JSON.stringify({
            'my-custom-api': { enabled: true, isCustom: true, displayName: 'My Custom', baseUrl: `${baseUrl}/v1` },
          }),
        },
      );
      expect(res.status).toBe(200);
      expect(res.json.ok).toBe(true);
      expect(res.json.status).toBe('connected');
      expect(res.json.color).toBe('green');
      expect(res.json.models).toEqual(['fallback-gpt']);
    } finally {
      return404ForModels = false;
    }
  });

  it('verifies Ollama tags and version endpoint with green status', async () => {
    const res = await callHealthRoute({
      provider: 'Ollama',
      baseUrl,
    });
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.status).toBe('connected');
    expect(res.json.color).toBe('green');
    expect(res.json.version).toBe('0.5.0');
    expect(res.json.models).toEqual(['llama3.2:latest']);
  });

  it('returns clear red error when Ollama is unreachable on closed port', async () => {
    const res = await callHealthRoute({
      provider: 'Ollama',
      baseUrl: 'http://127.0.0.1:59999',
    });
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(false);
    expect(res.json.status).toBe('error');
    expect(res.json.color).toBe('red');
    expect(res.json.message).toContain('Server could not reach Ollama');
  });

  it('validates provider URL rules and preserves custom provider lifecycle in LLMManager', () => {
    expect(
      normalizeProviderBaseUrl('https://api.example.com/v1/chat/completions/', {
        allowLocal: false,
        stripEndpointSuffixes: true,
      }),
    ).toBe('https://api.example.com/v1');
    expect(() => normalizeProviderBaseUrl('https://api.openai.com/v1', { allowLocal: false })).not.toThrow();
    expect(() => normalizeProviderBaseUrl('http://127.0.0.1:11434', { allowLocal: false })).toThrow();
    expect(normalizeProviderBaseUrl('localhost:11434', { allowLocal: true })).toBe('http://localhost:11434');

    const manager = LLMManager.getInstance();
    expect(manager.getAllProviders().some((p) => p.name === 'does-not-exist')).toBe(false);

    const custom = manager.getProvider('unit-custom', {
      'unit-custom': {
        enabled: true,
        isCustom: true,
        displayName: 'Unit Custom',
        baseUrl: `${baseUrl}/v1`,
      },
    });
    expect(custom).toBeInstanceOf(OpenAILikeProvider);
    expect((custom as OpenAILikeProvider).displayName).toBe('Unit Custom');
    expect(manager.getAllProviders().some((p) => p.name === 'unit-custom')).toBe(true);

    // Syncing without unit-custom removes the stale custom provider cleanly
    manager.syncCustomProviders({});
    expect(manager.getAllProviders().some((p) => p.name === 'unit-custom')).toBe(false);

    // Together uses its official default Base URL instead of throwing missing config
    const together = new TogetherProvider();
    expect(() =>
      together.getModelInstance({
        model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
        serverEnv: {} as Env,
        apiKeys: { Together: 'test-key' },
      }),
    ).not.toThrow();
  });
});
