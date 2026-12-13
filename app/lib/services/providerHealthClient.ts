import { map } from 'nanostores';
import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import {
  emitLocalModelsUpdated,
  normalizeLocalProviderUrl,
  probeLocalProviderReachable,
} from '~/lib/modules/llm/local-discovery';
import { providersStore } from '~/lib/stores/settings';
import type { ProviderHealthResponse } from '~/routes/api.provider-health';
import type { IProviderSetting } from '~/types/model';

export interface ProviderHealthRecord {
  provider: string;
  status: 'connected' | 'error' | 'checking' | 'unconfigured';
  color: 'green' | 'red' | 'neutral';
  badgeStatus: 'healthy' | 'unhealthy' | 'checking' | 'unknown';
  message: string;
  httpStatus?: number;
  latencyMs?: number;
  modelsCount?: number;
  models?: string[];
  version?: string;
  browserReachable?: boolean;
  checkedAt?: string;
}

export const providerHealthStore = map<Record<string, ProviderHealthRecord>>({});

export function clearProviderHealth(providerName: string) {
  const current = { ...providerHealthStore.get() };
  delete current[providerName];
  providerHealthStore.set(current);
}

function getProviderSettingsPayload(): Record<string, IProviderSetting> {
  const allSettings = providersStore.get();
  const payload: Record<string, IProviderSetting> = {};

  for (const [key, config] of Object.entries(allSettings)) {
    payload[key] = config.settings;
  }

  return payload;
}

export async function checkProviderHealth(options: {
  provider: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  customModels?: string;
}): Promise<ProviderHealthRecord> {
  const { provider, baseUrl, apiKey, model, customModels } = options;

  providerHealthStore.setKey(provider, {
    provider,
    status: 'checking',
    color: 'neutral',
    badgeStatus: 'checking',
    message: `Checking ${provider} connection...`,
  });

  const keys = getApiKeysFromCookies();
  const providerSettings = getProviderSettingsPayload();
  const effectiveBaseUrl = baseUrl ?? providerSettings[provider]?.baseUrl;

  try {
    const response = await fetch('/api/provider-health', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Keys': JSON.stringify(keys),
        'X-Provider-Settings': JSON.stringify(providerSettings),
      },
      body: JSON.stringify({
        provider,
        ...(effectiveBaseUrl !== undefined ? { baseUrl: effectiveBaseUrl } : {}),
        ...(apiKey !== undefined ? { apiKey } : {}),
        ...(model !== undefined ? { model } : {}),
        ...(customModels !== undefined ? { customModels } : {}),
      }),
    });

    const data = (await response.json()) as Partial<ProviderHealthResponse> & { message?: string };

    if (!response.ok && !data.status) {
      const errorRecord: ProviderHealthRecord = {
        provider,
        status: 'error',
        color: 'red',
        badgeStatus: 'unhealthy',
        message: data.message || `Health check failed with HTTP ${response.status}.`,
        httpStatus: response.status,
        checkedAt: new Date().toISOString(),
      };
      providerHealthStore.setKey(provider, errorRecord);

      return errorRecord;
    }

    const status = data.status || 'error';

    let message = data.message || (status === 'connected' ? 'Connected.' : 'Verification failed.');
    let browserReachable: boolean | undefined;
    let models = data.models;
    let modelsCount = data.modelsCount;

    // For local providers, also check browser reachability if backend cannot reach localhost directly
    if ((provider === 'Ollama' || provider === 'LMStudio') && status === 'error') {
      const normalizedLocal = normalizeLocalProviderUrl(provider, effectiveBaseUrl);
      const browserProbe = await probeLocalProviderReachable(provider, normalizedLocal, 3000);

      if (browserProbe.reachable) {
        browserReachable = true;
        models = browserProbe.models.map((m) => m.name);
        modelsCount = browserProbe.models.length;
        emitLocalModelsUpdated(provider, browserProbe.models);
        message = `Running in browser (${browserProbe.models.length} model${browserProbe.models.length === 1 ? '' : 's'} found), but the NovaBuilder server could not reach ${normalizedLocal}. Use a tunnel URL (for remote hosting) or run NovaBuilder locally.`;
      }
    } else if ((provider === 'Ollama' || provider === 'LMStudio') && status === 'connected') {
      browserReachable = true;
    }

    const record: ProviderHealthRecord = {
      provider,
      status,
      color: data.color || (status === 'connected' ? 'green' : status === 'error' ? 'red' : 'neutral'),
      badgeStatus: status === 'connected' ? 'healthy' : status === 'error' ? 'unhealthy' : 'unknown',
      message,
      httpStatus: data.httpStatus,
      latencyMs: data.latencyMs,
      modelsCount,
      models,
      version: data.version,
      browserReachable,
      checkedAt: data.checkedAt || new Date().toISOString(),
    };

    providerHealthStore.setKey(provider, record);

    return record;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unable to reach server health check endpoint.';

    const errorRecord: ProviderHealthRecord = {
      provider,
      status: 'error',
      color: 'red',
      badgeStatus: 'unhealthy',
      message: errorMessage,
      checkedAt: new Date().toISOString(),
    };

    providerHealthStore.setKey(provider, errorRecord);

    return errorRecord;
  }
}
