import Cookies from 'js-cookie';
import { map } from 'nanostores';
import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import { normalizeOllamaNumCtx } from '~/lib/common/prompts/local-ollama-prompt';
import { normalizeLocalProviderUrl } from '~/lib/modules/llm/local-discovery';
import {
  applyOllamaContextLength,
  readOllamaRuntimeState,
  type OllamaRunningModel,
} from '~/lib/modules/llm/ollama-sync';
import { providersStore, updateProviderSettings } from '~/lib/stores/settings';
import type { IProviderSetting } from '~/types/model';

const LAST_RUNTIME_CTX_STORAGE_KEY = 'novabuilder_ollama_last_runtime_ctx';

export interface OllamaSyncState {
  reachable: boolean;
  syncing: boolean;
  applying: boolean;
  runtimeNumCtx?: number;
  modelfileNumCtx?: number;
  maxContextLength?: number;
  envNumCtx?: number;
  activeRuntimeModel?: string;
  runningModels: OllamaRunningModel[];
  lastDirection?: 'from-ollama' | 'to-ollama';
  lastSyncedAt?: number;
  lastError?: string;
}

export const ollamaSyncStore = map<OllamaSyncState>({
  reachable: false,
  syncing: false,
  applying: false,
  runningModels: [],
});

function getLastObservedRuntimeCtx(): number | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }

  const raw = window.localStorage.getItem(LAST_RUNTIME_CTX_STORAGE_KEY);

  if (!raw) {
    return undefined;
  }

  const parsed = Number(raw);

  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function setLastObservedRuntimeCtx(value: number | undefined) {
  if (typeof window === 'undefined') {
    return;
  }

  if (value === undefined) {
    window.localStorage.removeItem(LAST_RUNTIME_CTX_STORAGE_KEY);
    return;
  }

  window.localStorage.setItem(LAST_RUNTIME_CTX_STORAGE_KEY, String(value));
}

function getProviderSettingsPayload(): Record<string, IProviderSetting> {
  const allSettings = providersStore.get();
  const payload: Record<string, IProviderSetting> = {};

  for (const [key, config] of Object.entries(allSettings)) {
    payload[key] = config.settings;
  }

  return payload;
}

function resolveTargetModel(explicitModel?: string): string | undefined {
  if (explicitModel && explicitModel.trim().length > 0 && explicitModel.trim() !== 'Qwen3.5 4B') {
    return explicitModel.trim();
  }

  const cookieModel = Cookies.get('selectedModel');

  if (cookieModel && cookieModel.trim().length > 0) {
    return cookieModel.trim();
  }

  return ollamaSyncStore.get().activeRuntimeModel;
}

export async function syncFromOllama(options?: { model?: string; baseUrl?: string }): Promise<OllamaSyncState> {
  const currentOllamaSettings = providersStore.get().Ollama?.settings;
  const effectiveBaseUrl = options?.baseUrl ?? currentOllamaSettings?.baseUrl;
  const targetModel = resolveTargetModel(options?.model);

  ollamaSyncStore.setKey('syncing', true);

  try {
    const keys = getApiKeysFromCookies();
    const providerSettings = getProviderSettingsPayload();
    const params = new URLSearchParams();

    if (targetModel) {
      params.set('model', targetModel);
    }

    if (effectiveBaseUrl) {
      params.set('baseUrl', effectiveBaseUrl);
    }

    const query = params.toString();

    const response = await fetch(`/api/ollama-sync${query ? `?${query}` : ''}`, {
      headers: {
        'X-Api-Keys': JSON.stringify(keys),
        'X-Provider-Settings': JSON.stringify(providerSettings),
      },
    });

    const contentType = response.headers.get('content-type') || '';

    let data: {
      reachable?: boolean;
      runtimeNumCtx?: number;
      modelfileNumCtx?: number;
      maxContextLength?: number;
      envNumCtx?: number;
      effectiveNumCtx?: number;
      activeModel?: OllamaRunningModel;
      runningModels?: OllamaRunningModel[];
      error?: string;
    } = { reachable: false };

    if (response.ok && contentType.includes('application/json')) {
      data = (await response.json()) as typeof data;
    }

    // Fallback to direct browser localhost probe if the server cannot reach local Ollama directly
    if (!data.reachable) {
      const localUrl = normalizeLocalProviderUrl('Ollama', effectiveBaseUrl);
      const browserState = await readOllamaRuntimeState(localUrl, targetModel, 2500);

      if (browserState.reachable) {
        data = {
          ...browserState,
          envNumCtx: data.envNumCtx,
        };
      }
    }

    const observedCtx = data.runtimeNumCtx ?? data.modelfileNumCtx ?? data.envNumCtx;
    const lastObserved = getLastObservedRuntimeCtx();
    const existingSavedCtx = currentOllamaSettings?.ollamaNumCtx;

    let direction = ollamaSyncStore.get().lastDirection;

    if (
      observedCtx !== undefined &&
      (existingSavedCtx === undefined || (lastObserved !== undefined && observedCtx !== lastObserved))
    ) {
      const normalizedObserved = normalizeOllamaNumCtx(observedCtx);

      if (existingSavedCtx !== normalizedObserved) {
        updateProviderSettings('Ollama', {
          ...(providersStore.get().Ollama?.settings || {}),
          ollamaNumCtx: normalizedObserved,
        });
      }

      setLastObservedRuntimeCtx(normalizedObserved);
      direction = 'from-ollama';
    } else if (observedCtx !== undefined && lastObserved === undefined) {
      setLastObservedRuntimeCtx(normalizeOllamaNumCtx(observedCtx));
    }

    const nextState: OllamaSyncState = {
      reachable: Boolean(data.reachable),
      syncing: false,
      applying: ollamaSyncStore.get().applying,
      runtimeNumCtx: data.runtimeNumCtx,
      modelfileNumCtx: data.modelfileNumCtx,
      maxContextLength: data.maxContextLength,
      envNumCtx: data.envNumCtx,
      activeRuntimeModel: data.activeModel?.name ?? data.runningModels?.[0]?.name,
      runningModels: data.runningModels ?? [],
      lastDirection: direction,
      lastSyncedAt: Date.now(),
      lastError: data.reachable ? undefined : data.error,
    };

    ollamaSyncStore.set(nextState);

    return nextState;
  } catch (error) {
    const nextState: OllamaSyncState = {
      ...ollamaSyncStore.get(),
      syncing: false,
      lastError: error instanceof Error ? error.message : 'Unable to sync with Ollama',
    };
    ollamaSyncStore.set(nextState);

    return nextState;
  }
}

export async function pushContextLengthToOllama(
  nextValue: number,
  options?: { model?: string; baseUrl?: string },
): Promise<{ ok: boolean; verifiedNumCtx?: number; error?: string }> {
  const normalizedCtx = normalizeOllamaNumCtx(nextValue);
  const currentSettings = providersStore.get().Ollama?.settings || {};

  // Update NovaBuilder store & cookie immediately and record expected runtime value to prevent poll race
  setLastObservedRuntimeCtx(normalizedCtx);
  updateProviderSettings('Ollama', {
    ...currentSettings,
    ollamaNumCtx: normalizedCtx,
  });

  ollamaSyncStore.setKey('applying', true);
  ollamaSyncStore.setKey('lastError', undefined);

  const effectiveBaseUrl = options?.baseUrl ?? currentSettings.baseUrl;
  const targetModel = resolveTargetModel(options?.model);

  try {
    const keys = getApiKeysFromCookies();
    const providerSettings = getProviderSettingsPayload();

    const response = await fetch('/api/ollama-sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Keys': JSON.stringify(keys),
        'X-Provider-Settings': JSON.stringify(providerSettings),
      },
      body: JSON.stringify({
        ...(targetModel ? { model: targetModel } : {}),
        ...(effectiveBaseUrl ? { baseUrl: effectiveBaseUrl } : {}),
        numCtx: normalizedCtx,
        keepAlive: '30m',
      }),
    });

    const contentType = response.headers.get('content-type') || '';

    let result: {
      ok?: boolean;
      model?: string;
      appliedNumCtx?: number;
      verifiedNumCtx?: number;
      runningModels?: OllamaRunningModel[];
      error?: string;
    } = contentType.includes('application/json') ? await response.json() : { ok: false };

    if (!result.ok) {
      const localUrl = normalizeLocalProviderUrl('Ollama', effectiveBaseUrl);
      const browserApply = await applyOllamaContextLength(localUrl, targetModel, normalizedCtx, '30m', 15_000);

      if (browserApply.ok) {
        result = browserApply;
      }
    }

    const verifiedNumCtx = result.verifiedNumCtx ?? normalizedCtx;

    if (result.ok) {
      setLastObservedRuntimeCtx(verifiedNumCtx);
      ollamaSyncStore.set({
        ...ollamaSyncStore.get(),
        reachable: true,
        applying: false,
        runtimeNumCtx: verifiedNumCtx,
        activeRuntimeModel: result.model || ollamaSyncStore.get().activeRuntimeModel,
        runningModels: result.runningModels ?? ollamaSyncStore.get().runningModels,
        lastDirection: 'to-ollama',
        lastSyncedAt: Date.now(),
        lastError: undefined,
      });

      return { ok: true, verifiedNumCtx };
    }

    ollamaSyncStore.set({
      ...ollamaSyncStore.get(),
      applying: false,
      lastError: result.error,
    });

    return { ok: false, error: result.error };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update Ollama context length';
    ollamaSyncStore.set({
      ...ollamaSyncStore.get(),
      applying: false,
      lastError: message,
    });

    return { ok: false, error: message };
  }
}
