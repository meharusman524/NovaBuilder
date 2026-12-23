import type { LanguageModel } from 'ai';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { BaseProvider, getOpenAILikeModel } from '~/lib/modules/llm/base-provider';
import { PROVIDER_METADATA } from '~/lib/modules/llm/provider-metadata';
import type { ModelInfo } from '~/lib/modules/llm/types';
import type { IProviderSetting } from '~/types/model';
import { logger } from '~/utils/logger';

interface CustomProviderConfig {
  name: string;
  displayName?: string;
  baseUrl?: string;
  apiTokenKey?: string;
  staticModels?: ModelInfo[];
}

const DEFAULT_POPULAR_MODELS = [
  'gpt-4o',
  'gpt-4o-mini',
  'gpt-4-turbo',
  'claude-3-5-sonnet',
  'deepseek-chat',
  'deepseek-coder',
  'llama-3.3-70b',
  'qwen-2.5-72b',
];

export default class OpenAILikeProvider extends BaseProvider {
  displayName?: string;
  isCustom?: boolean;
  private _resolvedBaseUrlByRaw: Map<string, string> = new Map();

  constructor(customConfig?: CustomProviderConfig) {
    if (customConfig?.name) {
      const envPrefix = customConfig.name.toUpperCase().replace(/[^A-Z0-9]/g, '_');
      super({
        name: customConfig.name,
        displayName: customConfig.displayName || customConfig.name,
        config: {
          baseUrl: customConfig.baseUrl,
          baseUrlKey: `${envPrefix}_API_BASE_URL`,
          apiTokenKey: customConfig.apiTokenKey || `${envPrefix}_API_KEY`,
        },
        staticModels: customConfig.staticModels || [],
      });
      this.displayName = customConfig.displayName || customConfig.name;
      this.isCustom = true;
    } else {
      super(PROVIDER_METADATA.OpenAILike);
      this.displayName = (PROVIDER_METADATA.OpenAILike as { displayName?: string }).displayName || 'OpenAI Compatible';
      this.isCustom = false;
    }
  }

  private _normalizeBaseUrl(rawUrl: string, serverEnv?: Record<string, string>): string {
    const normalized = normalizeProviderBaseUrl(rawUrl, {
      allowLocal: true,
      stripEndpointSuffixes: true,
    });

    return this.resolveDockerUrl(normalized, serverEnv);
  }

  async getDynamicModels(
    apiKeys?: Record<string, string>,
    settings?: IProviderSetting,
    serverEnv: Record<string, string> = {},
  ): Promise<ModelInfo[]> {
    const envPrefix = this.name.toUpperCase().replace(/[^A-Z0-9]/g, '_');

    const { baseUrl, apiKey } = this.getProviderBaseUrlAndKey({
      apiKeys,
      providerSettings: settings,
      serverEnv,
      defaultBaseUrlKey: `${envPrefix}_API_BASE_URL`,
      defaultApiTokenKey: `${envPrefix}_API_KEY`,
    });

    // Check user-specified custom models in settings or env first
    const customModelsInput =
      settings?.customModels ||
      settings?.OPENAI_LIKE_API_MODELS ||
      serverEnv[`${envPrefix}_MODELS`] ||
      serverEnv.OPENAI_LIKE_API_MODELS;

    const parsedCustomModels = customModelsInput ? this._parseModelsFromCustomString(customModelsInput) : [];

    if (!baseUrl) {
      return parsedCustomModels.length > 0 ? parsedCustomModels : [];
    }

    let cleanBaseUrl: string;

    try {
      cleanBaseUrl = this._normalizeBaseUrl(baseUrl, serverEnv);
    } catch (error) {
      logger.warn(`${this.name}: Invalid Base URL:`, error);
      return parsedCustomModels.length > 0 ? parsedCustomModels : [];
    }

    // Try fetching /models endpoint with headers
    const candidateUrls = [
      `${cleanBaseUrl}/models`,
      !cleanBaseUrl.endsWith('/v1') ? `${cleanBaseUrl}/v1/models` : `${cleanBaseUrl}/models`,
    ];

    const uniqueCandidateUrls = Array.from(new Set(candidateUrls));

    for (const url of uniqueCandidateUrls) {
      try {
        const appVersion = typeof __APP_VERSION === 'string' && __APP_VERSION.trim() ? __APP_VERSION.trim() : '';

        const headers: Record<string, string> = {
          Accept: 'application/json',
          'User-Agent': appVersion ? `NovaBuilder/${appVersion}` : 'NovaBuilder',
        };

        if (apiKey) {
          headers.Authorization = `Bearer ${apiKey}`;
        }

        const response = await fetch(url, {
          headers,
          signal: this.createTimeoutSignal(6000),
        });

        if (response.ok) {
          const contentType = response.headers.get('content-type') || '';

          if (contentType.includes('application/json')) {
            const res = (await response.json()) as any;

            let rawList: any[] = [];

            if (Array.isArray(res)) {
              rawList = res;
            } else if (Array.isArray(res?.data)) {
              rawList = res.data;
            } else if (Array.isArray(res?.models)) {
              rawList = res.models;
            }

            if (rawList.length > 0) {
              const fetchedModels = rawList
                .map((item) => {
                  const id = typeof item === 'string' ? item : item?.id || item?.name;

                  if (!id || typeof id !== 'string') {
                    return null;
                  }

                  return {
                    name: id,
                    label: this._generateModelLabel(id),
                    provider: this.name,
                    maxTokenAllowed: 8192,
                  };
                })
                .filter((item): item is ModelInfo => item !== null);

              if (fetchedModels.length > 0) {
                const resolvedBase = url.replace(/\/models$/i, '');
                this._resolvedBaseUrlByRaw.set(cleanBaseUrl, resolvedBase);

                // If user also provided custom models, merge them
                const fetchedNames = new Set(fetchedModels.map((m) => m.name));
                const nonDuplicateCustom = parsedCustomModels.filter((m) => !fetchedNames.has(m.name));

                return [...nonDuplicateCustom, ...fetchedModels];
              }
            }
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || err?.message?.includes('timeout') || err?.name === 'TimeoutError') {
          // Suppress timeout logs in sandbox
        } else {
          logger.debug(`${this.name}: Failed to fetch models from ${url}:`, err);
        }
      }
    }

    // If fetching /models failed (e.g. Cloudflare Ray ID 403, 404, or protected), use custom or sensible defaults
    if (parsedCustomModels.length > 0) {
      logger.info(`${this.name}: Using user-configured custom models`);
      return parsedCustomModels;
    }

    logger.info(`${this.name}: /models unavailable, returning popular OpenAI-compatible models fallback`);

    return DEFAULT_POPULAR_MODELS.map((modelName) => ({
      name: modelName,
      label: this._generateModelLabel(modelName),
      provider: this.name,
      maxTokenAllowed: 8192,
    }));
  }

  /**
   * Parse comma or semicolon separated models e.g. "gpt-4o, claude-3-5-sonnet:16000"
   */
  private _parseModelsFromCustomString(modelsStr: string): ModelInfo[] {
    if (!modelsStr || typeof modelsStr !== 'string') {
      return [];
    }

    try {
      const models: ModelInfo[] = [];
      const delimiter = modelsStr.includes(';') ? ';' : ',';
      const modelEntries = modelsStr.split(delimiter);

      for (const entry of modelEntries) {
        const trimmed = entry.trim();

        if (!trimmed) {
          continue;
        }

        const [modelPath, limitStr] = trimmed.split(':');

        if (!modelPath) {
          continue;
        }

        const limit = limitStr ? parseInt(limitStr.trim(), 10) : 8192;
        const modelName = modelPath.trim();
        const label = this._generateModelLabel(modelName);

        models.push({
          name: modelName,
          label,
          provider: this.name,
          maxTokenAllowed: isNaN(limit) ? 8192 : limit,
        });
      }

      return models;
    } catch (error) {
      logger.error(`${this.name}: Error parsing custom models:`, error);
      return [];
    }
  }

  private _generateModelLabel(modelPath: string): string {
    const parts = modelPath.split('/');
    const lastPart = parts[parts.length - 1];

    let label = lastPart
      .replace(/^accounts\//, '')
      .replace(/^fireworks\/models\//, '')
      .replace(/^models\//, '')
      .replace(/\b\w/g, (l) => l.toUpperCase())
      .replace(/\s+/g, '-');

    if (!label.includes('Fireworks') && !label.includes('OpenAI')) {
      label += ' (OpenAI Compatible)';
    }

    return label;
  }

  getModelInstance(options: {
    model: string;
    serverEnv: Env;
    apiKeys?: Record<string, string>;
    providerSettings?: Record<string, IProviderSetting>;
  }): LanguageModel {
    const { model, serverEnv, apiKeys, providerSettings } = options;
    const envRecord = this.convertEnvToRecord(serverEnv);
    const envPrefix = this.name.toUpperCase().replace(/[^A-Z0-9]/g, '_');

    const { baseUrl, apiKey } = this.getProviderBaseUrlAndKey({
      apiKeys,
      providerSettings: providerSettings?.[this.name],
      serverEnv: envRecord,
      defaultBaseUrlKey: `${envPrefix}_API_BASE_URL`,
      defaultApiTokenKey: `${envPrefix}_API_KEY`,
    });

    if (!baseUrl) {
      throw new Error(`Missing API Base URL for ${this.name} provider. Please configure Base URL in Settings.`);
    }

    const cleanBaseUrl = this._normalizeBaseUrl(baseUrl, envRecord);
    const effectiveBaseUrl = this._resolvedBaseUrlByRaw.get(cleanBaseUrl) || cleanBaseUrl;

    // Ensure non-empty apiKey for createOpenAI SDK even if local/unauthenticated
    const effectiveApiKey = apiKey || 'no-api-key-required';

    return getOpenAILikeModel(effectiveBaseUrl, effectiveApiKey, model);
  }
}
