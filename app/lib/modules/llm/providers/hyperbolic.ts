import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { BaseProvider } from '~/lib/modules/llm/base-provider';
import { PROVIDER_METADATA } from '~/lib/modules/llm/provider-metadata';
import type { ModelInfo } from '~/lib/modules/llm/types';
import type { IProviderSetting } from '~/types/model';

export default class HyperbolicProvider extends BaseProvider {
  constructor() {
    super(PROVIDER_METADATA.Hyperbolic);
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
      defaultBaseUrlKey: '',
      defaultApiTokenKey: 'HYPERBOLIC_API_KEY',
    });

    const baseUrl = normalizeProviderBaseUrl(fetchBaseUrl || 'https://api.hyperbolic.xyz/v1', {
      allowLocal: false,
      stripEndpointSuffixes: true,
    });

    if (!apiKey) {
      throw new Error(`Missing API key for ${this.name} provider`);
    }

    const response = await fetch(`${baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: this.createTimeoutSignal(6000),
    });

    if (!response.ok) {
      throw new Error(`Hyperbolic API error: ${response.status} ${response.statusText}`);
    }

    const res = (await response.json()) as any;

    const data = (res?.data || []).filter((model: any) => model.object === 'model' && model.supports_chat);

    return data.map((m: any) => ({
      name: m.id,
      label: `${m.id} - context ${m.context_length ? Math.floor(m.context_length / 1000) + 'k' : 'N/A'}`,
      provider: this.name,
      maxTokenAllowed: m.context_length || 8000,
    }));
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
      defaultBaseUrlKey: '',
      defaultApiTokenKey: 'HYPERBOLIC_API_KEY',
    });

    if (!apiKey) {
      throw new Error(`Missing API key for ${this.name} provider`);
    }

    const baseUrl = normalizeProviderBaseUrl(fetchBaseUrl || 'https://api.hyperbolic.xyz/v1', {
      allowLocal: false,
      stripEndpointSuffixes: true,
    });

    const openai = createOpenAI({
      baseURL: baseUrl,
      apiKey,
    });

    return openai.chat(model);
  }
}
