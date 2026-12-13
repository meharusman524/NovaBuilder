import type { LanguageModel } from 'ai';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { BaseProvider, getOpenAILikeModel } from '~/lib/modules/llm/base-provider';
import { PROVIDER_METADATA } from '~/lib/modules/llm/provider-metadata';
import type { ModelInfo } from '~/lib/modules/llm/types';
import type { IProviderSetting } from '~/types/model';

export default class TogetherProvider extends BaseProvider {
  constructor() {
    super(PROVIDER_METADATA.Together);
  }

  async getDynamicModels(
    apiKeys?: Record<string, string>,
    settings?: IProviderSetting,
    serverEnv: Record<string, string> = {},
  ): Promise<ModelInfo[]> {
    const { baseUrl: fetchBaseUrl, apiKey } = this.getProviderBaseUrlAndKey({
      apiKeys,
      providerSettings: settings,
      serverEnv,
      defaultBaseUrlKey: 'TOGETHER_API_BASE_URL',
      defaultApiTokenKey: 'TOGETHER_API_KEY',
    });

    const baseUrl = normalizeProviderBaseUrl(fetchBaseUrl || 'https://api.together.xyz/v1', {
      allowLocal: false,
      stripEndpointSuffixes: true,
    });

    if (!apiKey) {
      return [];
    }

    const response = await fetch(`${baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: this.createTimeoutSignal(6000),
    });

    if (!response.ok) {
      throw new Error(`Together API error: ${response.status} ${response.statusText}`);
    }

    const res = (await response.json()) as any;
    const data = (Array.isArray(res) ? res : res?.data || []).filter((model: any) => model.type === 'chat');

    return data.map((m: any) => {
      const inputPrice = typeof m.pricing?.input === 'number' ? m.pricing.input.toFixed(2) : '0.00';
      const outputPrice = typeof m.pricing?.output === 'number' ? m.pricing.output.toFixed(2) : '0.00';
      const contextK = m.context_length ? Math.floor(m.context_length / 1000) : 8;

      return {
        name: m.id,
        label: `${m.display_name || m.id} - in:$${inputPrice} out:$${outputPrice} - context ${contextK}k`,
        provider: this.name,
        maxTokenAllowed: m.context_length || 8000,
        maxCompletionTokens: 8192,
      };
    });
  }

  getModelInstance(options: {
    model: string;
    serverEnv: Env;
    apiKeys?: Record<string, string>;
    providerSettings?: Record<string, IProviderSetting>;
  }): LanguageModel {
    const { model, serverEnv, apiKeys, providerSettings } = options;

    const { baseUrl: fetchBaseUrl, apiKey } = this.getProviderBaseUrlAndKey({
      apiKeys,
      providerSettings: providerSettings?.[this.name],
      serverEnv: serverEnv as any,
      defaultBaseUrlKey: 'TOGETHER_API_BASE_URL',
      defaultApiTokenKey: 'TOGETHER_API_KEY',
    });

    if (!apiKey) {
      throw new Error(`Missing API key for ${this.name} provider`);
    }

    const baseUrl = normalizeProviderBaseUrl(fetchBaseUrl || 'https://api.together.xyz/v1', {
      allowLocal: false,
      stripEndpointSuffixes: true,
    });

    return getOpenAILikeModel(baseUrl, apiKey, model);
  }
}
