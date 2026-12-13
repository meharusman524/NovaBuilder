import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { toApiErrorResponse } from '~/lib/.server/api/errors';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { REQUEST_LIMITS, parseBody } from '~/lib/.server/api/schemas';
import { getApiKeysFromCookie, getProviderSettingsFromCookie } from '~/lib/api/cookies';
import {
  MAX_OLLAMA_NUM_CTX,
  MIN_OLLAMA_NUM_CTX,
  normalizeOllamaNumCtx,
} from '~/lib/common/prompts/local-ollama-prompt';
import { LLMManager } from '~/lib/modules/llm/manager';
import { applyOllamaContextLength, readOllamaRuntimeState } from '~/lib/modules/llm/ollama-sync';
import OllamaProvider from '~/lib/modules/llm/providers/ollama';
import { withSecurity } from '~/lib/security';
import type { IProviderSetting } from '~/types/model';

const applyOllamaSyncSchema = z.object({
  model: z.string().max(256).optional(),
  numCtx: z.number().int().min(MIN_OLLAMA_NUM_CTX).max(MAX_OLLAMA_NUM_CTX),
  baseUrl: z.string().max(2048).optional(),
  keepAlive: z.string().max(64).optional(),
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

function resolveOllamaContext(request: Request, serverEnv: Record<string, string>, overrideBaseUrl?: string) {
  const cookieHeader = request.headers.get('Cookie');

  const apiKeys = {
    ...getApiKeysFromCookie(cookieHeader),
    ...parseJsonHeader<Record<string, string>>(request.headers.get('X-Api-Keys')),
  };

  const providerSettings: Record<string, IProviderSetting> = {
    ...getProviderSettingsFromCookie(cookieHeader),
    ...parseJsonHeader<Record<string, IProviderSetting>>(request.headers.get('X-Provider-Settings')),
  };

  if (overrideBaseUrl && overrideBaseUrl.trim().length > 0) {
    providerSettings.Ollama = {
      ...providerSettings.Ollama,
      baseUrl: overrideBaseUrl.trim(),
    };
  }

  const llmManager = LLMManager.getInstance(serverEnv);
  const provider = llmManager.getProvider('Ollama', providerSettings);
  const ollamaProvider = provider instanceof OllamaProvider ? provider : new OllamaProvider();

  const baseUrl = ollamaProvider.resolveBaseUrl(apiKeys, providerSettings.Ollama, serverEnv);
  const envNumCtx = ollamaProvider.getConfiguredEnvNumCtx(serverEnv as unknown as Env);

  return { baseUrl, envNumCtx };
}

export const loader = withSecurity(ollamaSyncLoader, {
  allowedMethods: ['GET'],
});

export const action = withSecurity(ollamaSyncAction, {
  allowedMethods: ['POST'],
});

async function ollamaSyncLoader({ request, context }: LoaderFunctionArgs) {
  const serverEnv = ((context as unknown as { cloudflare?: { env?: Record<string, string> } } | undefined)?.cloudflare
    ?.env ?? {}) as Record<string, string>;

  const url = new URL(request.url);
  const model = url.searchParams.get('model') || undefined;
  const overrideBaseUrl = url.searchParams.get('baseUrl') || undefined;

  let baseUrl: string;
  let envNumCtx: number | undefined;

  try {
    const resolved = resolveOllamaContext(request, serverEnv, overrideBaseUrl);
    baseUrl = resolved.baseUrl;
    envNumCtx = resolved.envNumCtx;
  } catch (error) {
    return Response.json(
      {
        ok: false,
        reachable: false,
        error: error instanceof Error ? error.message : 'Invalid Ollama base URL',
      },
      { status: 400 },
    );
  }

  const state = await readOllamaRuntimeState(baseUrl, model);

  return Response.json({
    ok: state.reachable,
    ...state,
    envNumCtx,
    effectiveNumCtx: state.effectiveNumCtx ?? envNumCtx,
  });
}

async function ollamaSyncAction({ request, context }: ActionFunctionArgs) {
  let body;

  try {
    const rawBody = await readJsonBody(request, { maxBytes: REQUEST_LIMITS.MAX_LLMCALL_BODY_BYTES });
    body = parseBody(applyOllamaSyncSchema, rawBody, 'ollama-sync');
  } catch (error) {
    return toApiErrorResponse(error);
  }

  const serverEnv = ((context as unknown as { cloudflare?: { env?: Record<string, string> } } | undefined)?.cloudflare
    ?.env ?? {}) as Record<string, string>;

  let baseUrl: string;

  try {
    baseUrl = resolveOllamaContext(request, serverEnv, body.baseUrl).baseUrl;
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Invalid Ollama base URL',
      },
      { status: 400 },
    );
  }

  const result = await applyOllamaContextLength(
    baseUrl,
    body.model,
    normalizeOllamaNumCtx(body.numCtx),
    body.keepAlive || '30m',
  );

  return Response.json(result, { status: result.ok ? 200 : 502 });
}
