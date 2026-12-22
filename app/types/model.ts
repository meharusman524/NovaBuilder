import type { ModelInfo } from '~/lib/modules/llm/types';

export const OLLAMA_CONTEXT_LENGTHS = [4096, 8192, 16384, 32768, 65536, 131072] as const;
export type OllamaContextLength = number;
export const DEFAULT_OLLAMA_NUM_CTX: OllamaContextLength = 4096;
export type OllamaGpuProfile = 'auto' | 'small-gpu' | 'balanced' | 'high-vram';

export type ProviderInfo = {
  staticModels: ModelInfo[];
  name: string;
  displayName?: string;
  isCustom?: boolean;
  getDynamicModels?: (
    providerName: string,
    apiKeys?: Record<string, string>,
    providerSettings?: IProviderSetting,
    serverEnv?: Record<string, string>,
  ) => Promise<ModelInfo[]>;
  getApiKeyLink?: string;
  labelForGetApiKey?: string;
  icon?: string;
};

export interface IProviderSetting {
  enabled?: boolean;
  baseUrl?: string;
  OPENAI_LIKE_API_MODELS?: string;
  customModels?: string;
  isCustom?: boolean;
  displayName?: string;
  envKeyName?: string;
  ollamaNumCtx?: OllamaContextLength;
  ollamaLocalSystemPrompt?: boolean;
  ollamaThink?: boolean;
  ollamaContextTrimming?: boolean;
  ollamaGpuProfile?: OllamaGpuProfile;
}

export type IProviderConfig = ProviderInfo & {
  settings: IProviderSetting;
};
