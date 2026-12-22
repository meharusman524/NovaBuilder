import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { BaseProvider } from '~/lib/modules/llm/base-provider';
import { PROVIDER_METADATA } from '~/lib/modules/llm/provider-metadata';
import type { ModelInfo } from '~/lib/modules/llm/types';
import type { IProviderSetting } from '~/types/model';
import { logger } from '~/utils/logger';

export default class LMStudioProvider extends BaseProvider {
  constructor() {
    super(PROVIDER_METADATA.LMStudio);
  }

  private _resolveBaseUrlAndKey(
    apiKeys?: Record<string, string>,
    settings?: IProviderSetting,
    serverEnv?: Record<string, string>,
  ): { baseUrl: string; apiKey?: string } {
    const resolved = this.getProviderBaseUrlAndKey({
      apiKeys,
      providerSettings: settings,
      serverEnv,
      defaultBaseUrlKey: 'LMSTUDIO_API_BASE_URL',
      defaultApiTokenKey: 'LMSTUDIO_API_KEY',
    });

    let baseUrl = normalizeProviderBaseUrl(resolved.baseUrl || 'http://127.0.0.1:1234', {
      allowLocal: true,
      stripEndpointSuffixes: true,
    });

    baseUrl = baseUrl
      .replace(/\/+(?:v1)?\/?$/i, '')
      .replace(/^(https?:\/\/)(?:localhost|\[::1\]|::1)(?=(?::|\/|$))/i, '$1127.0.0.1');
    baseUrl = this.resolveDockerUrl(baseUrl, serverEnv);

    return { baseUrl, apiKey: resolved.apiKey };
  }

  async getDynamicModels(
    apiKeys?: Record<string, string>,
    settings?: IProviderSetting,
    serverEnv: Record<string, string> = {},
  ): Promise<ModelInfo[]> {
    let baseUrl: string;
    let apiKey: string | undefined;

    try {
      const resolved = this._resolveBaseUrlAndKey(apiKeys, settings, serverEnv);
      baseUrl = resolved.baseUrl;
      apiKey = resolved.apiKey;
    } catch (error) {
      logger.warn('Invalid LMStudio base URL configuration:', error);
      return [];
    }

    try {
      const response = await fetch(`${baseUrl}/v1/models`, {
        ...(apiKey ? { headers: { Authorization: `Bearer ${apiKey}` } } : {}),
        signal: this.createTimeoutSignal(),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = (await response.json()) as { data?: Array<{ id: string }> };

      return (data.data ?? []).map((model) => ({
        name: model.id,
        label: model.id,
        provider: this.name,
        maxTokenAllowed: 8000,
      }));
    } catch (error) {
      if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        logger.warn('LMStudio model fetch timed out — is LM Studio running?');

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
        logger.warn(`LMStudio not reachable at ${baseUrl} — is LM Studio running?`);

        return [];
      }

      logger.error('Error fetching LMStudio models:', error);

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

    const { baseUrl, apiKey } = this._resolveBaseUrlAndKey(apiKeys, providerSettings?.[this.name], envRecord);

    logger.debug('LMStudio Base Url used: ', baseUrl);

    const lmstudio = createOpenAI({
      baseURL: `${baseUrl}/v1`,
      apiKey: apiKey || 'lm-studio',
    });

    return lmstudio.chat(model);
  };
}
