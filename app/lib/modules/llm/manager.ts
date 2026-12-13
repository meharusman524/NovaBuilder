import { BaseProvider } from './base-provider';
import { setEnv } from './env';
import { DEFAULT_PROVIDER_NAME, PROVIDER_LIST } from './provider-metadata';
import OpenAILikeProvider from './providers/openai-like';
import * as providers from './registry';
import type { ModelInfo, ProviderInfo } from './types';
import type { IProviderSetting } from '~/types/model';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('LLMManager');

/*
 * Providers exposed to the app. Every other provider in ./registry stays
 * unregistered, so its models never reach the model picker.
 */
const ENABLED_PROVIDERS = new Set(PROVIDER_LIST.map(({ name }) => name));
const LOCAL_PROVIDER_NAMES = new Set(['Ollama', 'LMStudio']);

export class LLMManager {
  private static _instance: LLMManager;
  private _providers: Map<string, BaseProvider> = new Map();
  private _modelList: ModelInfo[] = [];
  private _env: Record<string, string> = {};

  private constructor(_env: Record<string, string>) {
    this._registerProvidersFromDirectory();
    this._env = _env;
    setEnv(_env);
  }

  static getInstance(env: Record<string, string> = {}): LLMManager {
    if (!LLMManager._instance) {
      LLMManager._instance = new LLMManager(env);
    } else if (Object.keys(env).length > 0) {
      // Update env on subsequent calls so Cloudflare Workers get fresh bindings
      LLMManager._instance._env = env;
      setEnv(env);
    }

    return LLMManager._instance;
  }
  get env() {
    return this._env;
  }

  private async _registerProvidersFromDirectory() {
    try {
      /*
       * Dynamically import all files from the providers directory
       * const providerModules = import.meta.glob('./providers/*.ts', { eager: true });
       */

      // Look for exported classes that extend BaseProvider
      for (const exportedItem of Object.values(providers)) {
        if (typeof exportedItem === 'function' && exportedItem.prototype instanceof BaseProvider) {
          const provider = new exportedItem();

          if (!ENABLED_PROVIDERS.has(provider.name)) {
            continue;
          }

          try {
            this.registerProvider(provider);
          } catch (error: any) {
            logger.warn('Failed To Register Provider: ', provider.name, 'error:', error.message);
          }
        }
      }
    } catch (error) {
      logger.error('Error registering providers:', error);
    }
  }

  registerProvider(provider: BaseProvider) {
    if (this._providers.has(provider.name)) {
      logger.warn(`Provider ${provider.name} is already registered. Skipping.`);
      return;
    }

    logger.info('Registering Provider: ', provider.name);
    this._providers.set(provider.name, provider);
    this._modelList = [...this._modelList, ...(provider.staticModels || [])];
  }

  syncCustomProviders(providerSettings?: Record<string, IProviderSetting>) {
    if (!providerSettings) {
      return;
    }

    // Remove deleted custom providers if settings explicitly list active providers
    for (const [name, provider] of Array.from(this._providers.entries())) {
      const isCustomInstance = provider instanceof OpenAILikeProvider && provider.isCustom;

      if (isCustomInstance && !(name in providerSettings)) {
        this._providers.delete(name);
      }
    }

    for (const [providerName, setting] of Object.entries(providerSettings)) {
      if (!setting || (!setting.isCustom && !setting.baseUrl)) {
        continue;
      }

      // Skip built-in providers unless updating OpenAILike or explicit custom providers
      const existing = this._providers.get(providerName);

      if (!existing) {
        if (setting.isCustom || setting.baseUrl) {
          const customProvider = new OpenAILikeProvider({
            name: providerName,
            displayName: setting.displayName || providerName,
            baseUrl: setting.baseUrl,
          });
          this.registerProvider(customProvider);
        }
      } else if (existing instanceof OpenAILikeProvider && existing.isCustom) {
        existing.displayName = setting.displayName || providerName;
        existing.config = {
          ...existing.config,
          ...(setting.baseUrl ? { baseUrl: setting.baseUrl } : {}),
        };
      }
    }
  }

  getProvider(name: string, providerSettings?: Record<string, IProviderSetting>): BaseProvider | undefined {
    if (providerSettings) {
      this.syncCustomProviders(providerSettings);
    }

    const provider = this._providers.get(name);

    if (provider) {
      return provider;
    }

    if (providerSettings?.[name] && (providerSettings[name].isCustom || providerSettings[name].baseUrl)) {
      const setting = providerSettings[name];

      const customProvider = new OpenAILikeProvider({
        name,
        displayName: setting.displayName || name,
        baseUrl: setting.baseUrl,
      });
      this.registerProvider(customProvider);

      return customProvider;
    }

    return new OpenAILikeProvider({ name });
  }

  getAllProviders(): BaseProvider[] {
    return Array.from(this._providers.values());
  }

  getModelList(): ModelInfo[] {
    return this._modelList;
  }

  async updateModelList(options: {
    apiKeys?: Record<string, string>;
    providerSettings?: Record<string, IProviderSetting>;
    serverEnv?: Record<string, string>;
    enabledProviderNames?: string[];
  }): Promise<ModelInfo[]> {
    const { apiKeys, providerSettings, serverEnv, enabledProviderNames } = options;

    this.syncCustomProviders(providerSettings);

    let enabledProviders = Array.from(this._providers.values()).map((p) => p.name);

    if (enabledProviderNames) {
      enabledProviders = enabledProviders.filter((name) => enabledProviderNames.includes(name));
    }

    if (!enabledProviderNames && providerSettings && Object.keys(providerSettings).length > 0) {
      enabledProviders = enabledProviders.filter((name) => {
        if (LOCAL_PROVIDER_NAMES.has(name)) {
          return providerSettings[name]?.enabled !== false;
        }

        return providerSettings[name]?.enabled;
      });
    }

    // Get dynamic models from all providers that support them
    const dynamicModels = await Promise.all(
      Array.from(this._providers.values())
        .filter((provider) => enabledProviders.includes(provider.name))
        .filter(
          (provider): provider is BaseProvider & Required<Pick<ProviderInfo, 'getDynamicModels'>> =>
            !!provider.getDynamicModels,
        )
        .map(async (provider) => {
          const isLocalProvider = LOCAL_PROVIDER_NAMES.has(provider.name);
          const cachedModels = isLocalProvider ? null : provider.getModelsFromCache(options);

          if (cachedModels && cachedModels.length > 0) {
            return cachedModels;
          }

          const dynamicModels = await provider
            .getDynamicModels(apiKeys, providerSettings?.[provider.name], serverEnv)
            .then((models) => {
              if (!isLocalProvider && models.length > 0) {
                logger.info(`Caching ${models.length} dynamic models for ${provider.name}`);
                provider.storeDynamicModels(options, models);
              }

              return models;
            })
            .catch((err) => {
              const message = err instanceof Error ? err.message : String(err);
              const lower = message.toLowerCase();

              if (
                lower.includes('missing api key') ||
                lower.includes('401') ||
                lower.includes('403') ||
                lower.includes('unauthorized')
              ) {
                logger.debug(`Dynamic models unavailable for ${provider.name}: ${message}`);
              } else {
                logger.warn(`Dynamic models unavailable for ${provider.name}: ${message}`);
              }

              return [];
            });

          return dynamicModels;
        }),
    );

    const staticModels = Array.from(this._providers.values())
      .filter((provider) => enabledProviders.includes(provider.name))
      .flatMap((provider) => provider.staticModels || []);

    const dynamicModelsFlat = dynamicModels.flat();
    const dynamicModelKeys = dynamicModelsFlat.map((d) => `${d.name}-${d.provider}`);
    const filteredStaticModels = staticModels.filter((m) => !dynamicModelKeys.includes(`${m.name}-${m.provider}`));

    // Combine static and dynamic models
    const modelList = [...dynamicModelsFlat, ...filteredStaticModels];
    modelList.sort((a, b) => a.name.localeCompare(b.name));
    this._modelList = modelList;

    return modelList;
  }
  getStaticModelList() {
    return [...this._providers.values()].flatMap((p) => p.staticModels || []);
  }
  async getModelListFromProvider(
    providerArg: BaseProvider,
    options: {
      apiKeys?: Record<string, string>;
      providerSettings?: Record<string, IProviderSetting>;
      serverEnv?: Record<string, string>;
    },
  ): Promise<ModelInfo[]> {
    const provider = this._providers.get(providerArg.name);

    if (!provider) {
      throw new Error(`Provider ${providerArg.name} not found`);
    }

    const staticModels = provider.staticModels || [];

    if (!provider.getDynamicModels) {
      return staticModels;
    }

    const { apiKeys, providerSettings, serverEnv } = options;

    const isLocalProvider = LOCAL_PROVIDER_NAMES.has(provider.name);

    const cachedModels = isLocalProvider
      ? null
      : provider.getModelsFromCache({
          apiKeys,
          providerSettings,
          serverEnv,
        });

    if (cachedModels && cachedModels.length > 0) {
      logger.info(`Found ${cachedModels.length} cached models for ${provider.name}`);

      const cachedModelNames = new Set(cachedModels.map((model) => model.name));

      return [...cachedModels, ...staticModels.filter((model) => !cachedModelNames.has(model.name))];
    }

    logger.info(`Getting dynamic models for ${provider.name}`);

    const dynamicModels = await provider
      .getDynamicModels?.(apiKeys, providerSettings?.[provider.name], serverEnv)
      .then((models) => {
        logger.info(`Got ${models.length} dynamic models for ${provider.name}`);

        if (!isLocalProvider && models.length > 0) {
          provider.storeDynamicModels(options, models);
        }

        return models;
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        const lower = message.toLowerCase();

        if (
          lower.includes('missing api key') ||
          lower.includes('401') ||
          lower.includes('403') ||
          lower.includes('unauthorized')
        ) {
          logger.debug(`Dynamic models unavailable for ${provider.name}: ${message}`);
        } else {
          logger.warn(`Dynamic models unavailable for ${provider.name}: ${message}`);
        }

        return [];
      });

    const dynamicModelsName = dynamicModels.map((d) => d.name);
    const filteredStaticList = staticModels.filter((m) => !dynamicModelsName.includes(m.name));
    const modelList = [...dynamicModels, ...filteredStaticList];
    modelList.sort((a, b) => a.name.localeCompare(b.name));

    return modelList;
  }
  getStaticModelListFromProvider(providerArg: BaseProvider) {
    const provider = this._providers.get(providerArg.name);

    if (!provider) {
      throw new Error(`Provider ${providerArg.name} not found`);
    }

    return [...(provider.staticModels || [])];
  }

  getDefaultProvider(): BaseProvider {
    /*
     * Prefer OpenRouter explicitly. Registration order follows the export
     * order of ./registry, which would otherwise make the default depend on
     * which provider happens to be listed first.
     */
    const openRouter = this._providers.get(DEFAULT_PROVIDER_NAME);

    if (openRouter) {
      return openRouter;
    }

    const firstProvider = this._providers.values().next().value;

    if (!firstProvider) {
      throw new Error('No providers registered');
    }

    return firstProvider;
  }
}
