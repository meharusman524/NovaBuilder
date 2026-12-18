import { generateText, type UIMessage } from 'ai';
import type { ActionFunctionArgs } from 'react-router';
import {
  ApiError,
  isTokenLimitFailure,
  toApiErrorResponse,
  toMissingCredentialError,
  toSafeTextStream,
  toTokenLimitError,
} from '~/lib/.server/api/errors';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { REQUEST_LIMITS, asProviderInfo, llmCallRequestSchema, parseBody } from '~/lib/.server/api/schemas';
import { MAX_TOKENS, PROVIDER_COMPLETION_LIMITS, isReasoningModel } from '~/lib/.server/llm/constants';
import { toLlmCallResponse } from '~/lib/.server/llm/llmcall-response';
import { streamText } from '~/lib/.server/llm/stream-text';
import { getApiKeysFromCookie, getProviderSettingsFromCookie } from '~/lib/api/cookies';
import { OLLAMA_LOCAL_SYSTEM_PROMPT, resolveOllamaSettings } from '~/lib/common/prompts/local-ollama-prompt';
import { LLMManager } from '~/lib/modules/llm/manager';
import type { ModelInfo } from '~/lib/modules/llm/types';
import { createMessage } from '~/lib/persistence/messageMigration';
import { withSecurity } from '~/lib/security';
import type { IProviderSetting } from '~/types/model';
import { cleanModelTokens } from '~/utils/cleanModelTokens';
import { createScopedLogger } from '~/utils/logger';

export const action = withSecurity(llmCallAction, {
  allowedMethods: ['POST'],
});

async function getModelList(options: {
  apiKeys?: Record<string, string>;
  providerSettings?: Record<string, IProviderSetting>;
  serverEnv?: Record<string, string>;
}) {
  const llmManager = LLMManager.getInstance(import.meta.env);
  return llmManager.updateModelList(options);
}

const logger = createScopedLogger('api.llmcall');

function getCompletionTokenLimit(modelDetails: ModelInfo): number {
  const contextWindow =
    modelDetails.maxTokenAllowed && modelDetails.maxTokenAllowed > 0 ? modelDetails.maxTokenAllowed : undefined;

  // 1. If model specifies completion tokens, use that (bounded safely when contextWindow is smaller or equal)
  if (modelDetails.maxCompletionTokens && modelDetails.maxCompletionTokens > 0) {
    if (contextWindow && modelDetails.maxCompletionTokens >= contextWindow) {
      return Math.max(256, Math.floor(contextWindow / 2));
    }

    return modelDetails.maxCompletionTokens;
  }

  // 2. Use provider-specific default, bounded by context window if smaller or equal
  const providerDefault = PROVIDER_COMPLETION_LIMITS[modelDetails.provider];

  if (providerDefault) {
    return contextWindow && providerDefault >= contextWindow
      ? Math.max(256, Math.floor(contextWindow / 2))
      : providerDefault;
  }

  // 3. Final fallback to MAX_TOKENS, capped safely within context window
  const fallbackCap = Math.min(MAX_TOKENS, 16384);

  if (contextWindow && fallbackCap >= contextWindow) {
    return Math.max(256, Math.floor(contextWindow / 2));
  }

  return fallbackCap;
}

function validateTokenLimits(modelDetails: ModelInfo, requestedTokens: number): { valid: boolean; error?: string } {
  const modelMaxTokens = modelDetails.maxTokenAllowed || 128000;
  const maxCompletionTokens = getCompletionTokenLimit(modelDetails);

  // Check against model's context window
  if (requestedTokens > modelMaxTokens) {
    return {
      valid: false,
      error: `Requested tokens (${requestedTokens}) exceed model's context window (${modelMaxTokens}). Please reduce your request size.`,
    };
  }

  // Check against completion token limits
  if (requestedTokens > maxCompletionTokens) {
    return {
      valid: false,
      error: `Requested tokens (${requestedTokens}) exceed model's completion limit (${maxCompletionTokens}). Consider using a model with higher token limits.`,
    };
  }

  return { valid: true };
}

async function llmCallAction({ context, request }: ActionFunctionArgs) {
  /*
   * Bounded read + schema check before any provider call. The previous
   * `request.json<T>()` was a compile-time assertion only: `message` and
   * `system` were unbounded strings and `provider` was destructured before any
   * validation, so `{ provider: {} }` threw a TypeError on `.name` deep inside
   * the handler and surfaced as a 500.
   */
  let body;

  try {
    const rawBody = await readJsonBody(request, { maxBytes: REQUEST_LIMITS.MAX_LLMCALL_BODY_BYTES });

    body = parseBody(llmCallRequestSchema, rawBody, 'llmcall');
  } catch (error) {
    return toApiErrorResponse(error);
  }

  const { system, message, model, streamOutput } = body;
  const provider = asProviderInfo(body.provider);
  const { name: providerName } = provider;

  const cookieHeader = request.headers.get('Cookie');

  let apiKeys = getApiKeysFromCookie(cookieHeader);
  let providerSettings = getProviderSettingsFromCookie(cookieHeader);

  const headerKeys = request.headers.get('X-Api-Keys');

  if (headerKeys) {
    try {
      const parsed = JSON.parse(headerKeys);
      apiKeys = { ...apiKeys, ...parsed };
    } catch {
      // ignore invalid header JSON
    }
  }

  const headerSettings = request.headers.get('X-Provider-Settings');

  if (headerSettings) {
    try {
      const parsed = JSON.parse(headerSettings);
      providerSettings = { ...providerSettings, ...parsed };
    } catch {
      // ignore invalid header JSON
    }
  }

  if (body.providerSettings && typeof body.providerSettings === 'object' && !Array.isArray(body.providerSettings)) {
    providerSettings = {
      ...providerSettings,
      ...(body.providerSettings as Record<string, IProviderSetting>),
    };
  }

  if (streamOutput) {
    try {
      const result = await streamText({
        options: {
          system,
        },
        messages: [
          /*
           * Cast: createMessage returns the SDK-independent AnyMessage so the
           * migration module survives the version bump, but the object it
           * builds is a valid UIMessage.
           */
          createMessage({ role: 'user', text: `${message}` }) as unknown as Omit<UIMessage, 'id'>,
        ],
        env: context.cloudflare?.env as any,
        apiKeys,
        providerSettings,
        model,
        provider: providerName,
      });

      return new Response(toSafeTextStream(result.textStream), {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
        },
      });
    } catch (error: unknown) {
      if (isTokenLimitFailure(error)) {
        return toApiErrorResponse(toTokenLimitError(providerName));
      }

      if (error instanceof Error && error.message?.includes('API key')) {
        return toApiErrorResponse(toMissingCredentialError(providerName, error.message));
      }

      return toApiErrorResponse(error, providerName);
    }
  } else {
    try {
      const models = await getModelList({ apiKeys, providerSettings, serverEnv: context.cloudflare?.env as any });

      const llmManager = LLMManager.getInstance(
        (context.cloudflare?.env as unknown as Record<string, string>) || import.meta.env,
      );

      const providerInfo = llmManager.getProvider(providerName, providerSettings);

      if (!providerInfo) {
        throw new ApiError(`Provider "${provider.name}" is not a supported provider.`, {
          status: 400,
          code: 'unknown_provider',
          isRetryable: false,
          provider: providerName,
        });
      }

      let modelDetails = models.find((m: ModelInfo) => m.name === model && m.provider === providerName);

      if (!modelDetails) {
        modelDetails = models.find((m: ModelInfo) => m.name === model);
      }

      if (!modelDetails) {
        modelDetails = {
          name: model,
          label: model,
          provider: providerName,
          maxTokenAllowed: 32000,
        };
      }

      const dynamicMaxTokens = modelDetails ? getCompletionTokenLimit(modelDetails) : Math.min(MAX_TOKENS, 16384);

      // Validate token limits before making API request
      const validation = validateTokenLimits(modelDetails, dynamicMaxTokens);

      if (!validation.valid) {
        throw new ApiError(validation.error!, {
          status: 400,
          code: 'token_limit_exceeded',
          isRetryable: false,
          provider: providerName,
        });
      }

      logger.info(`Generating response Provider: ${provider.name}, Model: ${modelDetails.name}`);

      // DEBUG: Log reasoning model detection
      const isReasoning = isReasoningModel(modelDetails.name);
      logger.info(`DEBUG: Model "${modelDetails.name}" detected as reasoning model: ${isReasoning}`);

      /*
       * v5 folded maxTokens and maxCompletionTokens into maxOutputTokens. The old
       * keys are no longer read, so keeping them meant no output cap at all.
       */
      const tokenParams = { maxOutputTokens: dynamicMaxTokens };

      const isOllama = providerName === 'Ollama';

      const ollamaDefaultNumCtx =
        isOllama && 'getDefaultNumCtx' in providerInfo && typeof providerInfo.getDefaultNumCtx === 'function'
          ? (providerInfo.getDefaultNumCtx(context.cloudflare?.env as any) as number)
          : undefined;

      const ollamaConfig = isOllama ? resolveOllamaSettings(providerSettings?.Ollama, ollamaDefaultNumCtx) : undefined;
      const useLocalOllamaPrompt = Boolean(isOllama && ollamaConfig?.useLocalSystemPrompt);

      // Filter out unsupported parameters for reasoning models
      const baseParams = {
        system: system || (useLocalOllamaPrompt ? OLLAMA_LOCAL_SYSTEM_PROMPT : undefined),
        messages: [
          {
            role: 'user' as const,
            content: `${message}`,
          },
        ],
        model: providerInfo.getModelInstance({
          model: modelDetails.name,
          serverEnv: context.cloudflare?.env as any,
          apiKeys,
          providerSettings,
        }),
        ...tokenParams,
        toolChoice: 'none' as const,
        ...(isOllama
          ? {
              providerOptions: {
                ollama: {
                  think: ollamaConfig!.think,
                  options: {
                    num_ctx: ollamaConfig!.numCtx,
                    temperature: 0.2,
                  },
                },
              },
            }
          : {}),
      };

      // For reasoning models, set temperature to 1 (required by OpenAI API)
      const finalParams = isReasoning
        ? { ...baseParams, temperature: 1 } // Set to 1 for reasoning models (only supported value)
        : { ...baseParams, temperature: isOllama ? 0.2 : 0 };

      // DEBUG: Log final parameters
      logger.info(
        `DEBUG: Final params for model "${modelDetails.name}":`,
        JSON.stringify(
          {
            isReasoning,
            hasTemperature: 'temperature' in finalParams,
            hasMaxOutputTokens: 'maxOutputTokens' in finalParams,
            paramKeys: Object.keys(finalParams).filter((key) => !['model', 'messages', 'system'].includes(key)),
            tokenParams,
            finalParams: Object.fromEntries(
              Object.entries(finalParams).filter(([key]) => !['model', 'messages', 'system'].includes(key)),
            ),
          },
          null,
          2,
        ),
      );

      const result = await generateText(finalParams);
      logger.info(`Generated response`);

      const payload = toLlmCallResponse(result);

      if (payload && typeof payload.text === 'string') {
        payload.text = cleanModelTokens(payload.text);
      }

      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
        },
      });
    } catch (error: unknown) {
      /*
       * Token-limit failures are the user's call to make, not a server fault, so
       * they get an actionable 400 rather than falling through to a 500 whose
       * message says only "An unexpected error occurred".
       */
      if (isTokenLimitFailure(error)) {
        return toApiErrorResponse(toTokenLimitError(providerName));
      }

      if (error instanceof Error && error.message.includes('API key')) {
        return toApiErrorResponse(toMissingCredentialError(providerName, error.message));
      }

      return toApiErrorResponse(error, providerName);
    }
  }
}
