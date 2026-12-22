import { wrapLanguageModel, type LanguageModel } from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { normalizeOllamaNumCtx } from '~/lib/common/prompts/local-ollama-prompt';
import { BaseProvider } from '~/lib/modules/llm/base-provider';
import { getEnv } from '~/lib/modules/llm/env';
import { PROVIDER_METADATA } from '~/lib/modules/llm/provider-metadata';
import type { ModelInfo } from '~/lib/modules/llm/types';
import { DEFAULT_OLLAMA_NUM_CTX, type IProviderSetting } from '~/types/model';
import { logger } from '~/utils/logger';

interface OllamaModelDetails {
  parent_model: string;
  format: string;
  family: string;
  families: string[];
  parameter_size: string;
  quantization_level: string;
}

export interface OllamaModel {
  name: string;
  model: string;
  modified_at: string;
  size: number;
  digest: string;
  details: OllamaModelDetails;
}

export interface OllamaApiResponse {
  models: OllamaModel[];
}

const DEFAULT_OLLAMA_KEEP_ALIVE = '30m';

function createOllamaFetchWithKeepAlive(keepAlive: string): typeof fetch {
  return async (input, init) => {
    if (init && typeof init.body === 'string' && (!init.method || init.method.toUpperCase() === 'POST')) {
      try {
        const parsed = JSON.parse(init.body) as Record<string, unknown>;

        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.keep_alive === undefined) {
          parsed.keep_alive = keepAlive;

          return fetch(input, {
            ...init,
            body: JSON.stringify(parsed),
          });
        }
      } catch {
        // Leave non-JSON bodies untouched.
      }
    }

    return fetch(input, init);
  };
}

export default class OllamaProvider extends BaseProvider {
  constructor() {
    super(PROVIDER_METADATA.Ollama);
  }

  getConfiguredEnvNumCtx(serverEnv?: Env): number | undefined {
    const envRecord = this.convertEnvToRecord(serverEnv);

    const raw =
      envRecord.DEFAULT_NUM_CTX ||
      envRecord.OLLAMA_CONTEXT_LENGTH ||
      process.env.DEFAULT_NUM_CTX ||
      process.env.OLLAMA_CONTEXT_LENGTH ||
      getEnv().DEFAULT_NUM_CTX ||
      getEnv().OLLAMA_CONTEXT_LENGTH;

    const configured = Number(raw);

    return Number.isSafeInteger(configured) && configured > 0 ? configured : undefined;
  }

  getDefaultNumCtx(serverEnv?: Env): number {
    return this.getConfiguredEnvNumCtx(serverEnv) ?? DEFAULT_OLLAMA_NUM_CTX;
  }

  resolveBaseUrl(
    apiKeys?: Record<string, string>,
    settings?: IProviderSetting,
    serverEnv?: Record<string, string>,
  ): string {
    const resolved = this.getProviderBaseUrlAndKey({
      apiKeys,
      providerSettings: settings,
      serverEnv,
      defaultBaseUrlKey: 'OLLAMA_API_BASE_URL',
      defaultApiTokenKey: '',
    });

    let baseUrl = normalizeProviderBaseUrl(resolved.baseUrl || 'http://127.0.0.1:11434', {
      allowLocal: true,
      stripEndpointSuffixes: true,
    });

    baseUrl = baseUrl
      .replace(/\/+(?:api|v1)?\/?$/i, '')
      .replace(/^(https?:\/\/)(?:localhost|\[::1\]|::1)(?=(?::|\/|$))/i, '$1127.0.0.1');
    baseUrl = this.resolveDockerUrl(baseUrl, serverEnv);

    return baseUrl;
  }

  async getDynamicModels(
    apiKeys?: Record<string, string>,
    settings?: IProviderSetting,
    serverEnv: Record<string, string> = {},
  ): Promise<ModelInfo[]> {
    let baseUrl: string;

    try {
      baseUrl = this.resolveBaseUrl(apiKeys, settings, serverEnv);
    } catch (error) {
      logger.warn('Invalid Ollama base URL configuration:', error);
      return [];
    }

    try {
      const response = await fetch(`${baseUrl}/api/tags`, {
        signal: this.createTimeoutSignal(),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = (await response.json()) as Partial<OllamaApiResponse>;

      return (data.models ?? []).map((model: OllamaModel) => ({
        name: model.name,
        label: model.details?.parameter_size ? `${model.name} (${model.details.parameter_size})` : model.name,
        provider: this.name,
        maxTokenAllowed: 32000,
      }));
    } catch (error) {
      if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        logger.warn('Ollama model fetch timed out — is Ollama running?');

        return [];
      }

      const errMessage = error instanceof Error ? error.message.toLowerCase() : '';

      const errCode =
        error && typeof error === 'object' && 'cause' in error
          ? String((error.cause as { code?: unknown } | undefined)?.code ?? '')
          : '';

      if (
        error instanceof TypeError ||
        errMessage.includes('fetch') ||
        errMessage.includes('network') ||
        errCode === 'ECONNREFUSED'
      ) {
        logger.warn(`Ollama not reachable at ${baseUrl} — is Ollama running?`);

        return [];
      }

      logger.error('Error fetching Ollama models:', error);

      return [];
    }
  }

  getModelInstance: (options: {
    model: string;
    serverEnv?: Env;
    apiKeys?: Record<string, string>;
    providerSettings?: Record<string, IProviderSetting>;
  }) => LanguageModel = (options) => {
    const { apiKeys, providerSettings, serverEnv, model } = options;
    const envRecord = this.convertEnvToRecord(serverEnv);

    const baseUrl = this.resolveBaseUrl(apiKeys, providerSettings?.[this.name], envRecord);

    logger.debug('Ollama Base Url used: ', baseUrl);

    const ollamaProvider = createOllama({
      baseURL: `${baseUrl}/api`,
      fetch: createOllamaFetchWithKeepAlive(DEFAULT_OLLAMA_KEEP_ALIVE),
    });

    const ollamaSettings = providerSettings?.[this.name];
    const defaultNumCtx = this.getDefaultNumCtx(serverEnv);

    const numCtx =
      ollamaSettings?.ollamaNumCtx !== undefined
        ? normalizeOllamaNumCtx(ollamaSettings.ollamaNumCtx, defaultNumCtx)
        : defaultNumCtx;

    const defaultThink = ollamaSettings?.ollamaThink === true;

    return wrapLanguageModel({
      model: ollamaProvider.chat(model),
      middleware: {
        specificationVersion: 'v4',

        // The chat adapter reads generation settings from providerOptions on each call.
        transformParams: async ({ params }) => {
          const ollama = params.providerOptions?.ollama;
          const options = ollama?.options;
          const overrides = options && typeof options === 'object' && !Array.isArray(options) ? options : {};

          return {
            ...params,
            providerOptions: {
              ...params.providerOptions,
              ollama: {
                ...ollama,
                think: ollama?.think !== undefined ? ollama.think : defaultThink,
                options: { num_ctx: numCtx, temperature: 0.2, ...overrides },
              },
            },
          };
        },
      },
    });
  };
}
