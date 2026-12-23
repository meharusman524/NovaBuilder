import crypto from 'node:crypto';
import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { toApiErrorResponse } from '~/lib/.server/api/errors';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { REQUEST_LIMITS, parseBody } from '~/lib/.server/api/schemas';
import { getApiKeysFromCookie, getProviderSettingsFromCookie } from '~/lib/api/cookies';
import { LLMManager } from '~/lib/modules/llm/manager';
import OpenAILikeProvider from '~/lib/modules/llm/providers/openai-like';
import { withSecurity } from '~/lib/security';
import type { IProviderSetting } from '~/types/model';

const providerHealthRequestSchema = z.looseObject({
  provider: z.string().min(1).max(128),
  baseUrl: z.string().max(2048).optional(),
  apiKey: z.string().max(4096).optional(),
  model: z.string().max(256).optional(),
  customModels: z.string().max(8192).optional(),
});

export type ProviderHealthState = 'connected' | 'error' | 'unconfigured';
export type ProviderHealthColor = 'green' | 'red' | 'neutral';

export interface ProviderHealthResponse {
  ok: boolean;
  provider: string;
  status: ProviderHealthState;
  color: ProviderHealthColor;
  message: string;
  httpStatus?: number;
  latencyMs?: number;
  modelsCount?: number;
  models?: string[];
  version?: string;
  checkedAt: string;
}

export const action = withSecurity(providerHealthAction, {
  allowedMethods: ['POST'],
});

function parseJsonHeader<T extends Record<string, any>>(value: string | null): T {
  if (!value) {
    return {} as T;
  }

  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? (parsed as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

function buildResult(
  provider: string,
  status: ProviderHealthState,
  message: string,
  extra: Partial<Omit<ProviderHealthResponse, 'ok' | 'provider' | 'status' | 'color' | 'message' | 'checkedAt'>> = {},
): Response {
  const color: ProviderHealthColor = status === 'connected' ? 'green' : status === 'error' ? 'red' : 'neutral';

  return Response.json({
    ok: status === 'connected',
    provider,
    status,
    color,
    message,
    ...extra,
    checkedAt: new Date().toISOString(),
  } satisfies ProviderHealthResponse);
}

function extractModelNames(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') {
    if (Array.isArray(payload)) {
      return payload
        .map((item) =>
          typeof item === 'string'
            ? item
            : (item as { id?: string; name?: string })?.id || (item as { name?: string })?.name,
        )
        .filter((name): name is string => typeof name === 'string' && name.length > 0);
    }

    return [];
  }

  const obj = payload as { data?: unknown[]; models?: unknown[] };
  const list = Array.isArray(obj.data) ? obj.data : Array.isArray(obj.models) ? obj.models : [];

  return list
    .map((item) => {
      if (typeof item === 'string') {
        return item;
      }

      if (item && typeof item === 'object') {
        const record = item as { id?: unknown; name?: unknown };
        const raw = typeof record.id === 'string' ? record.id : typeof record.name === 'string' ? record.name : '';

        return raw.replace(/^models\//, '');
      }

      return '';
    })
    .filter((name) => name.length > 0);
}

function formatHttpFailureMessage(provider: string, status: number, statusText?: string): string {
  if (status === 401) {
    return `Authentication failed for ${provider} (HTTP 401 Unauthorized). Check your API key.`;
  }

  if (status === 402) {
    return `${provider} rejected the request due to billing or quota limits (HTTP 402). Check your account credits.`;
  }

  if (status === 403) {
    return `Access denied by ${provider} (HTTP 403 Forbidden). Check your API key permissions or Base URL.`;
  }

  if (status === 404) {
    return `Endpoint not found for ${provider} (HTTP 404). Check the configured Base URL.`;
  }

  if (status === 429) {
    return `${provider} rate-limited the verification request (HTTP 429). Key appears valid, but quota/rate limit is active.`;
  }

  return `${provider} returned HTTP ${status}${statusText ? ` ${statusText}` : ''}.`;
}

function collectErrorDiagnostics(error: unknown): { codes: string[]; messages: string[] } {
  const codes: string[] = [];
  const messages: string[] = [];
  const visited = new Set<unknown>();
  const queue: unknown[] = [error];

  while (queue.length > 0) {
    const current = queue.shift();

    if (!current || visited.has(current)) {
      continue;
    }

    visited.add(current);

    if (current instanceof Error) {
      if (current.message) {
        messages.push(current.message);
      }

      const code = (current as { code?: unknown }).code;

      if (typeof code === 'string' && code) {
        codes.push(code.toUpperCase());
      }

      if (current.cause) {
        queue.push(current.cause);
      }

      if ('errors' in current && Array.isArray((current as { errors?: unknown[] }).errors)) {
        queue.push(...(current as { errors: unknown[] }).errors);
      }
    } else if (typeof current === 'object') {
      const record = current as { code?: unknown; message?: unknown; cause?: unknown; errors?: unknown[] };

      if (typeof record.code === 'string' && record.code) {
        codes.push(record.code.toUpperCase());
      }

      if (typeof record.message === 'string' && record.message) {
        messages.push(record.message);
      }

      if (record.cause) {
        queue.push(record.cause);
      }

      if (Array.isArray(record.errors)) {
        queue.push(...record.errors);
      }
    } else {
      messages.push(String(current));
    }
  }

  return { codes, messages };
}

function formatNetworkFailureMessage(provider: string, error: unknown, isLocalProvider = false): string {
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return `Connection to ${provider} timed out after 6 seconds.`;
  }

  const { codes, messages } = collectErrorDiagnostics(error);
  const combined = messages.join(' ').toLowerCase();

  if (
    codes.includes('ECONNREFUSED') ||
    combined.includes('econnrefused') ||
    combined.includes('connection refused') ||
    combined.includes('unable to connect')
  ) {
    return isLocalProvider
      ? `Server could not reach ${provider} (connection refused). Ensure ${provider} is running and reachable from the app server (remote servers cannot reach localhost on your PC without a tunnel URL or local app).`
      : `Connection refused by ${provider}. Check that the Base URL is correct and the service is running.`;
  }

  if (
    codes.includes('ENOTFOUND') ||
    codes.includes('EAI_AGAIN') ||
    combined.includes('enotfound') ||
    combined.includes('getaddrinfo')
  ) {
    return `Could not resolve hostname for ${provider}. Verify the Base URL.`;
  }

  return isLocalProvider
    ? `Network error connecting to ${provider}. Ensure ${provider} is running and reachable from the app server (remote servers cannot reach localhost on your computer without a tunnel URL or local app).`
    : `Network error connecting to ${provider}. Verify the Base URL and internet connectivity.`;
}

function generateZaiJwt(apiKey: string): string {
  const [id, secret] = apiKey.split('.');

  if (!id || !secret) {
    throw new Error('Invalid Z.ai API key format. Expected "id.secret".');
  }

  const now = Date.now();
  const payload = { apiKey: id, exp: now + 3600 * 1000, timestamp: now };
  const header = { alg: 'HS256', sign_type: 'SIGN' };

  const b64 = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj)).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${b64(header)}.${b64(payload)}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  return `${b64(header)}.${b64(payload)}.${sig}`;
}

async function probeGetJson(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 6000,
): Promise<{ ok: boolean; status: number; statusText: string; data?: unknown; latencyMs: number }> {
  const start = performance.now();

  const response = await fetch(url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });

  const latencyMs = Math.round(performance.now() - start);
  const contentType = response.headers.get('content-type') || '';

  let data: unknown;

  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = undefined;
    }
  }

  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    data,
    latencyMs,
  };
}

async function providerHealthAction({ context, request }: ActionFunctionArgs): Promise<Response> {
  let body: z.output<typeof providerHealthRequestSchema>;

  try {
    const rawBody = await readJsonBody(request, { maxBytes: REQUEST_LIMITS.MAX_LLMCALL_BODY_BYTES });
    body = parseBody(providerHealthRequestSchema, rawBody, 'provider-health');
  } catch (error) {
    return toApiErrorResponse(error);
  }

  const serverEnv = (context.cloudflare?.env as unknown as Record<string, string> | undefined) ?? {};
  const cookieHeader = request.headers.get('Cookie');

  const apiKeys = {
    ...getApiKeysFromCookie(cookieHeader),
    ...parseJsonHeader<Record<string, string>>(request.headers.get('X-Api-Keys')),
    ...(body.apiKey ? { [body.provider]: body.apiKey.trim() } : {}),
  };

  const providerSettings: Record<string, IProviderSetting> = {
    ...getProviderSettingsFromCookie(cookieHeader),
    ...parseJsonHeader<Record<string, IProviderSetting>>(request.headers.get('X-Provider-Settings')),
  };

  if (body.baseUrl !== undefined || body.customModels !== undefined) {
    providerSettings[body.provider] = {
      ...providerSettings[body.provider],
      ...(body.baseUrl !== undefined ? { baseUrl: body.baseUrl.trim() } : {}),
      ...(body.customModels !== undefined ? { customModels: body.customModels } : {}),
    };
  }

  const llmManager = LLMManager.getInstance(serverEnv);
  llmManager.syncCustomProviders(providerSettings);

  const knownProvider = llmManager.getAllProviders().find((item) => item.name === body.provider);
  const customSetting = providerSettings[body.provider];

  const isKnown =
    Boolean(knownProvider) ||
    body.provider === 'OpenAILike' ||
    Boolean(customSetting && (customSetting.isCustom || customSetting.baseUrl));

  if (!isKnown) {
    return buildResult(body.provider, 'error', `Unknown provider "${body.provider}".`, {
      httpStatus: 404,
    });
  }

  const provider = llmManager.getProvider(body.provider, providerSettings);

  if (!provider) {
    return buildResult(body.provider, 'error', `Unknown provider "${body.provider}".`, {
      httpStatus: 404,
    });
  }

  const setting = providerSettings[provider.name];

  const isCustomOrOpenAILike =
    provider.name === 'OpenAILike' || (provider instanceof OpenAILikeProvider && provider.isCustom);

  const resolvedCreds = provider.getProviderBaseUrlAndKey({
    apiKeys,
    providerSettings: setting,
    serverEnv,
    defaultBaseUrlKey: provider.config.baseUrlKey || '',
    defaultApiTokenKey: provider.config.apiTokenKey || '',
  });

  // 1. Ollama
  if (provider.name === 'Ollama') {
    let cleanBaseUrl: string;

    try {
      cleanBaseUrl = normalizeProviderBaseUrl(resolvedCreds.baseUrl || 'http://127.0.0.1:11434', {
        allowLocal: true,
        stripEndpointSuffixes: true,
      }).replace(/\/+(?:api|v1)?\/?$/i, '');

      const isDocker = process?.env?.RUNNING_IN_DOCKER === 'true' || serverEnv?.RUNNING_IN_DOCKER === 'true';

      if (isDocker) {
        cleanBaseUrl = cleanBaseUrl
          .replace('localhost', 'host.docker.internal')
          .replace('127.0.0.1', 'host.docker.internal');
      } else {
        cleanBaseUrl = cleanBaseUrl.replace(/^(https?:\/\/)localhost(?=(?::|\/|$))/i, '$1127.0.0.1');
      }
    } catch (error) {
      return buildResult(provider.name, 'error', error instanceof Error ? error.message : 'Invalid Ollama Base URL.');
    }

    try {
      const tags = await probeGetJson(`${cleanBaseUrl}/api/tags`, { Accept: 'application/json' });

      if (!tags.ok) {
        return buildResult(
          provider.name,
          'error',
          formatHttpFailureMessage(provider.name, tags.status, tags.statusText),
          {
            httpStatus: tags.status,
            latencyMs: tags.latencyMs,
          },
        );
      }

      const models = extractModelNames(tags.data);

      let version: string | undefined;

      try {
        const ver = await probeGetJson(`${cleanBaseUrl}/api/version`, { Accept: 'application/json' }, 2500);

        if (ver.ok && ver.data && typeof ver.data === 'object' && 'version' in ver.data) {
          version = String((ver.data as { version?: unknown }).version || '');
        }
      } catch {
        // optional
      }

      return buildResult(
        provider.name,
        'connected',
        `Connected to Ollama (${models.length} model${models.length === 1 ? '' : 's'} available).`,
        {
          httpStatus: tags.status,
          latencyMs: tags.latencyMs,
          modelsCount: models.length,
          models: models.slice(0, 20),
          ...(version ? { version } : {}),
        },
      );
    } catch (error) {
      return buildResult(provider.name, 'error', formatNetworkFailureMessage(provider.name, error, true));
    }
  }

  // 2. LM Studio
  if (provider.name === 'LMStudio') {
    let cleanBaseUrl: string;

    try {
      cleanBaseUrl = normalizeProviderBaseUrl(resolvedCreds.baseUrl || 'http://127.0.0.1:1234', {
        allowLocal: true,
        stripEndpointSuffixes: true,
      }).replace(/\/+(?:v1)?\/?$/i, '');

      const isDocker = process?.env?.RUNNING_IN_DOCKER === 'true' || serverEnv?.RUNNING_IN_DOCKER === 'true';

      if (isDocker) {
        cleanBaseUrl = cleanBaseUrl
          .replace('localhost', 'host.docker.internal')
          .replace('127.0.0.1', 'host.docker.internal');
      } else {
        cleanBaseUrl = cleanBaseUrl.replace(/^(https?:\/\/)localhost(?=(?::|\/|$))/i, '$1127.0.0.1');
      }
    } catch (error) {
      return buildResult(
        provider.name,
        'error',
        error instanceof Error ? error.message : 'Invalid LM Studio Base URL.',
      );
    }

    try {
      const headers: Record<string, string> = { Accept: 'application/json' };

      if (resolvedCreds.apiKey) {
        headers.Authorization = `Bearer ${resolvedCreds.apiKey}`;
      }

      const res = await probeGetJson(`${cleanBaseUrl}/v1/models`, headers);

      if (!res.ok) {
        return buildResult(
          provider.name,
          'error',
          formatHttpFailureMessage(provider.name, res.status, res.statusText),
          {
            httpStatus: res.status,
            latencyMs: res.latencyMs,
          },
        );
      }

      const models = extractModelNames(res.data);

      return buildResult(
        provider.name,
        'connected',
        `Connected to LM Studio (${models.length} model${models.length === 1 ? '' : 's'} available).`,
        {
          httpStatus: res.status,
          latencyMs: res.latencyMs,
          modelsCount: models.length,
          models: models.slice(0, 20),
        },
      );
    } catch (error) {
      return buildResult(provider.name, 'error', formatNetworkFailureMessage(provider.name, error, true));
    }
  }

  // 3. OpenAILike & Custom Providers
  if (isCustomOrOpenAILike) {
    if (!resolvedCreds.baseUrl) {
      return buildResult(provider.name, 'unconfigured', 'Base URL is not configured yet.');
    }

    let cleanBaseUrl: string;

    try {
      cleanBaseUrl = normalizeProviderBaseUrl(resolvedCreds.baseUrl, {
        allowLocal: true,
        stripEndpointSuffixes: true,
      });
    } catch (error) {
      return buildResult(provider.name, 'error', error instanceof Error ? error.message : 'Invalid Base URL.');
    }

    const appVersion = typeof __APP_VERSION === 'string' && __APP_VERSION.trim() ? __APP_VERSION.trim() : '';

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': appVersion ? `NovaBuilder/${appVersion}` : 'NovaBuilder',
    };

    if (resolvedCreds.apiKey) {
      headers.Authorization = `Bearer ${resolvedCreds.apiKey}`;
    }

    const candidateModelUrls = Array.from(
      new Set([`${cleanBaseUrl}/models`, ...(cleanBaseUrl.endsWith('/v1') ? [] : [`${cleanBaseUrl}/v1/models`])]),
    );

    let lastStatus: number | undefined;
    let lastStatusText: string | undefined;
    let lastLatency: number | undefined;

    for (const modelsUrl of candidateModelUrls) {
      try {
        const res = await probeGetJson(modelsUrl, headers);
        lastStatus = res.status;
        lastStatusText = res.statusText;
        lastLatency = res.latencyMs;

        if (res.ok) {
          const models = extractModelNames(res.data);

          return buildResult(
            provider.name,
            'connected',
            models.length > 0
              ? `Connected (${models.length} model${models.length === 1 ? '' : 's'} discovered).`
              : 'Endpoint reachable (HTTP 200).',
            {
              httpStatus: res.status,
              latencyMs: res.latencyMs,
              modelsCount: models.length,
              models: models.slice(0, 20),
            },
          );
        }

        if (res.status === 401 || res.status === 403) {
          return buildResult(
            provider.name,
            'error',
            formatHttpFailureMessage(provider.name, res.status, res.statusText),
            {
              httpStatus: res.status,
              latencyMs: res.latencyMs,
            },
          );
        }
      } catch (error) {
        return buildResult(provider.name, 'error', formatNetworkFailureMessage(provider.name, error, false));
      }
    }

    // Fallback probe on /chat/completions if a model name was provided or configured in customModels
    const customModelCandidate =
      body.model?.trim() ||
      (setting?.customModels || '')
        .split(/[,;]/)
        .map((s) => s.trim().split(':')[0]?.trim())
        .find(Boolean);

    if (customModelCandidate) {
      try {
        const start = performance.now();

        const chatRes = await fetch(`${cleanBaseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            ...headers,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: customModelCandidate,
            messages: [{ role: 'user', content: 'ping' }],
            max_tokens: 1,
          }),
          signal: AbortSignal.timeout(8000),
        });

        const latencyMs = Math.round(performance.now() - start);

        if (chatRes.ok) {
          return buildResult(
            provider.name,
            'connected',
            `Connected via /chat/completions with "${customModelCandidate}".`,
            {
              httpStatus: chatRes.status,
              latencyMs,
              modelsCount: 1,
              models: [customModelCandidate],
            },
          );
        }

        return buildResult(
          provider.name,
          'error',
          formatHttpFailureMessage(provider.name, chatRes.status, chatRes.statusText),
          {
            httpStatus: chatRes.status,
            latencyMs,
          },
        );
      } catch (error) {
        return buildResult(provider.name, 'error', formatNetworkFailureMessage(provider.name, error, false));
      }
    }

    return buildResult(
      provider.name,
      'error',
      lastStatus
        ? `${formatHttpFailureMessage(provider.name, lastStatus, lastStatusText)} Configure a custom model ID to test /chat/completions directly.`
        : 'Could not verify custom endpoint.',
      {
        httpStatus: lastStatus,
        latencyMs: lastLatency,
      },
    );
  }

  // 4. Built-in Cloud Providers
  const apiKey = resolvedCreds.apiKey?.trim();

  if (!apiKey) {
    return buildResult(provider.name, 'unconfigured', 'No API key configured.');
  }

  try {
    if (provider.name === 'AmazonBedrock') {
      let parsed: { region?: string; accessKeyId?: string; secretAccessKey?: string };

      try {
        parsed = JSON.parse(apiKey);
      } catch {
        return buildResult(
          provider.name,
          'error',
          'Invalid AWS Bedrock JSON. Expected {"region":"...","accessKeyId":"...","secretAccessKey":"..."}.',
        );
      }

      if (!parsed?.region || !parsed?.accessKeyId || !parsed?.secretAccessKey) {
        return buildResult(
          provider.name,
          'error',
          'Missing required AWS Bedrock fields: region, accessKeyId, secretAccessKey.',
        );
      }

      const start = performance.now();

      const regionRes = await fetch(`https://bedrock-runtime.${encodeURIComponent(parsed.region)}.amazonaws.com/`, {
        method: 'GET',
        signal: AbortSignal.timeout(5000),
      });

      const latencyMs = Math.round(performance.now() - start);

      // AWS Bedrock runtime responds 403/404 to unsigned requests, proving regional endpoint reachability
      return buildResult(
        provider.name,
        'connected',
        `Bedrock credentials JSON valid and region "${parsed.region}" reachable.`,
        {
          httpStatus: regionRes.status,
          latencyMs,
        },
      );
    }

    if (provider.name === 'Z.ai') {
      let jwt: string;

      try {
        jwt = generateZaiJwt(apiKey);
      } catch (error) {
        return buildResult(provider.name, 'error', error instanceof Error ? error.message : 'Invalid Z.ai key format.');
      }

      const baseUrl = normalizeProviderBaseUrl(resolvedCreds.baseUrl || 'https://api.z.ai/api/paas/v4', {
        allowLocal: false,
        stripEndpointSuffixes: true,
      });

      const res = await probeGetJson(`${baseUrl}/models`, {
        Authorization: `Bearer ${jwt}`,
        Accept: 'application/json',
      });

      if (!res.ok) {
        return buildResult(
          provider.name,
          'error',
          formatHttpFailureMessage(provider.name, res.status, res.statusText),
          {
            httpStatus: res.status,
            latencyMs: res.latencyMs,
          },
        );
      }

      const models = extractModelNames(res.data);

      return buildResult(
        provider.name,
        'connected',
        `Connected (${models.length} model${models.length === 1 ? '' : 's'}).`,
        {
          httpStatus: res.status,
          latencyMs: res.latencyMs,
          modelsCount: models.length,
          models: models.slice(0, 20),
        },
      );
    }

    if (provider.name === 'Perplexity') {
      const start = performance.now();

      const res = await fetch('https://api.perplexity.ai/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: body.model?.trim() || 'sonar',
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
        }),
        signal: AbortSignal.timeout(8000),
      });

      const latencyMs = Math.round(performance.now() - start);

      if (!res.ok) {
        return buildResult(
          provider.name,
          'error',
          formatHttpFailureMessage(provider.name, res.status, res.statusText),
          {
            httpStatus: res.status,
            latencyMs,
          },
        );
      }

      return buildResult(provider.name, 'connected', 'Connected to Perplexity API.', {
        httpStatus: res.status,
        latencyMs,
      });
    }

    const endpointMap: Record<string, { url: string; headers: Record<string, string> }> = {
      OpenAI: {
        url: 'https://api.openai.com/v1/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Deepseek: {
        url: 'https://api.deepseek.com/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Anthropic: {
        url: 'https://api.anthropic.com/v1/models',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      },
      Google: {
        url: 'https://generativelanguage.googleapis.com/v1beta/models',
        headers: { 'x-goog-api-key': apiKey },
      },
      xAI: {
        url: 'https://api.x.ai/v1/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Mistral: {
        url: 'https://api.mistral.ai/v1/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      OpenRouter: {
        url: 'https://openrouter.ai/api/v1/auth/key',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Github: {
        url: 'https://models.github.ai/v1/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Together: {
        url: `${normalizeProviderBaseUrl(resolvedCreds.baseUrl || 'https://api.together.xyz/v1', {
          allowLocal: false,
          stripEndpointSuffixes: true,
        })}/models`,
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Groq: {
        url: 'https://api.groq.com/openai/v1/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Fireworks: {
        url: 'https://api.fireworks.ai/v1/accounts/fireworks/models?page_size=5',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Cerebras: {
        url: 'https://api.cerebras.ai/v1/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Cohere: {
        url: 'https://api.cohere.com/v1/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Hyperbolic: {
        url: `${normalizeProviderBaseUrl(resolvedCreds.baseUrl || 'https://api.hyperbolic.xyz/v1', {
          allowLocal: false,
          stripEndpointSuffixes: true,
        })}/models`,
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      Moonshot: {
        url: 'https://api.moonshot.ai/v1/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      HuggingFace: {
        url: 'https://huggingface.co/api/whoami-v2',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
    };

    const target = endpointMap[provider.name];

    if (!target) {
      return buildResult(provider.name, 'error', `Health check is not configured for "${provider.name}".`);
    }

    const res = await probeGetJson(target.url, { ...target.headers, Accept: 'application/json' });

    if (!res.ok) {
      return buildResult(provider.name, 'error', formatHttpFailureMessage(provider.name, res.status, res.statusText), {
        httpStatus: res.status,
        latencyMs: res.latencyMs,
      });
    }

    const models = extractModelNames(res.data);

    return buildResult(
      provider.name,
      'connected',
      models.length > 0
        ? `Connected (${models.length} model${models.length === 1 ? '' : 's'} verified).`
        : `Connected to ${provider.name} API.`,
      {
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        ...(models.length > 0 ? { modelsCount: models.length, models: models.slice(0, 20) } : {}),
      },
    );
  } catch (error) {
    return buildResult(provider.name, 'error', formatNetworkFailureMessage(provider.name, error, false));
  }
}
