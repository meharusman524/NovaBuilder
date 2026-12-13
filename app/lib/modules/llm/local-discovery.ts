import type { ModelInfo } from './types';

export const LOCAL_MODELS_UPDATED_EVENT = 'novabuilder:local-models-updated';
export const PROVIDER_SETTINGS_UPDATED_EVENT = 'novabuilder:provider-settings-updated';

export interface LocalModelsUpdatedDetail {
  provider: 'Ollama' | 'LMStudio';
  models: ModelInfo[];
}

export function normalizeLocalProviderUrl(providerName: 'Ollama' | 'LMStudio', rawUrl?: string): string {
  const defaultUrl = providerName === 'Ollama' ? 'http://127.0.0.1:11434' : 'http://127.0.0.1:1234';
  const trimmed = (rawUrl || defaultUrl).trim();

  const stripped =
    providerName === 'Ollama' ? trimmed.replace(/\/+(?:api|v1)?\/?$/i, '') : trimmed.replace(/\/+(?:v1)?\/?$/i, '');

  return stripped.replace(/^(https?:\/\/)localhost(?=(?::|\/|$))/i, '$1127.0.0.1');
}

export function emitLocalModelsUpdated(provider: 'Ollama' | 'LMStudio', models: ModelInfo[]) {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(
    new CustomEvent<LocalModelsUpdatedDetail>(LOCAL_MODELS_UPDATED_EVENT, {
      detail: { provider, models },
    }),
  );
}

export function emitProviderSettingsUpdated(provider?: string, reason: 'models' | 'options' = 'models') {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(
    new CustomEvent<{ provider?: string; reason?: 'models' | 'options' }>(PROVIDER_SETTINGS_UPDATED_EVENT, {
      detail: { provider, reason },
    }),
  );
}

export async function probeLocalProviderReachable(
  providerName: 'Ollama' | 'LMStudio',
  rawUrl?: string,
  timeoutMs = 3000,
): Promise<{ reachable: boolean; models: ModelInfo[]; error?: string }> {
  const baseUrl = normalizeLocalProviderUrl(providerName, rawUrl);
  const endpoint = providerName === 'Ollama' ? `${baseUrl}/api/tags` : `${baseUrl}/v1/models`;

  try {
    const signal =
      typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(timeoutMs) : undefined;

    const response = await fetch(endpoint, {
      signal,
    });

    if (!response.ok) {
      return {
        reachable: false,
        models: [],
        error: `HTTP ${response.status}: ${response.statusText}`,
      };
    }

    if (providerName === 'Ollama') {
      const data = (await response.json()) as {
        models?: Array<{ name: string; details?: { parameter_size?: string } }>;
      };

      const models = (data.models ?? [])
        .filter((model) => typeof model?.name === 'string' && model.name.length > 0)
        .map((model) => ({
          name: model.name,
          label: model.details?.parameter_size ? `${model.name} (${model.details.parameter_size})` : model.name,
          provider: 'Ollama',
          maxTokenAllowed: 8000,
        }));

      return { reachable: true, models };
    }

    const data = (await response.json()) as { data?: Array<{ id: string }> };

    const models = (data.data ?? [])
      .filter((model) => typeof model?.id === 'string' && model.id.length > 0)
      .map((model) => ({
        name: model.id,
        label: model.id,
        provider: 'LMStudio',
        maxTokenAllowed: 8000,
      }));

    return { reachable: true, models };
  } catch (error) {
    return {
      reachable: false,
      models: [],
      error: error instanceof Error ? error.message : 'Unable to reach local endpoint',
    };
  }
}

export async function probeLocalProviderModels(
  providerName: 'Ollama' | 'LMStudio',
  rawUrl?: string,
  timeoutMs = 3000,
): Promise<ModelInfo[]> {
  const result = await probeLocalProviderReachable(providerName, rawUrl, timeoutMs);
  return result.models;
}
