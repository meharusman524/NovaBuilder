import { normalizeOllamaNumCtx } from '~/lib/common/prompts/local-ollama-prompt';

export interface OllamaRunningModel {
  name: string;
  model: string;
  size?: number;
  size_vram?: number;
  expires_at?: string;
  context_length?: number;
}

export interface OllamaRuntimeState {
  reachable: boolean;
  baseUrl: string;
  runningModels: OllamaRunningModel[];
  activeModel?: OllamaRunningModel;
  runtimeNumCtx?: number;
  modelfileNumCtx?: number;
  maxContextLength?: number;
  effectiveNumCtx?: number;
  error?: string;
}

export interface OllamaApplyResult {
  ok: boolean;
  baseUrl: string;
  model: string;
  appliedNumCtx: number;
  verifiedNumCtx?: number;
  runningModels: OllamaRunningModel[];
  error?: string;
}

export function parseOllamaModelfileNumCtx(parameters?: string): number | undefined {
  if (!parameters || typeof parameters !== 'string') {
    return undefined;
  }

  const match = parameters.match(/^\s*num_ctx\s+(\d+)\b/im);

  if (!match) {
    return undefined;
  }

  const parsed = Number(match[1]);

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return undefined;
  }

  return normalizeOllamaNumCtx(parsed);
}

export function extractOllamaMaxContextLength(modelInfo?: Record<string, unknown>): number | undefined {
  if (!modelInfo || typeof modelInfo !== 'object') {
    return undefined;
  }

  for (const [key, value] of Object.entries(modelInfo)) {
    if (key.endsWith('.context_length') || key === 'context_length') {
      const numeric = typeof value === 'number' ? value : Number(value);

      if (Number.isSafeInteger(numeric) && numeric > 0) {
        return numeric;
      }
    }
  }

  return undefined;
}

function createSignal(timeoutMs: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal) {
    return AbortSignal.timeout(timeoutMs);
  }

  return undefined;
}

export function matchRunningModel(
  runningModels: OllamaRunningModel[],
  targetModel?: string,
): OllamaRunningModel | undefined {
  if (runningModels.length === 0) {
    return undefined;
  }

  if (targetModel && targetModel.trim().length > 0) {
    const normalizedTarget = targetModel.trim().toLowerCase();

    const exact = runningModels.find(
      (item) => item.name?.toLowerCase() === normalizedTarget || item.model?.toLowerCase() === normalizedTarget,
    );

    if (exact) {
      return exact;
    }

    const baseTarget = normalizedTarget.split(':')[0];

    const familyMatch = runningModels.find(
      (item) =>
        item.name?.toLowerCase().split(':')[0] === baseTarget || item.model?.toLowerCase().split(':')[0] === baseTarget,
    );

    if (familyMatch) {
      return familyMatch;
    }
  }

  return runningModels[0];
}

export async function readOllamaRuntimeState(
  baseUrl: string,
  model?: string,
  timeoutMs = 4000,
): Promise<OllamaRuntimeState> {
  const cleanUrl = baseUrl.replace(/\/+$/, '');

  try {
    const psResponse = await fetch(`${cleanUrl}/api/ps`, {
      signal: createSignal(timeoutMs),
    });

    if (!psResponse.ok) {
      return {
        reachable: false,
        baseUrl: cleanUrl,
        runningModels: [],
        error: `Ollama /api/ps returned HTTP ${psResponse.status}`,
      };
    }

    const psData = (await psResponse.json()) as { models?: OllamaRunningModel[] };
    const runningModels = Array.isArray(psData.models) ? psData.models : [];
    const activeModel = matchRunningModel(runningModels, model);
    const rawRuntimeCtx = activeModel?.context_length;

    const runtimeNumCtx =
      typeof rawRuntimeCtx === 'number' && Number.isSafeInteger(rawRuntimeCtx) && rawRuntimeCtx > 0
        ? normalizeOllamaNumCtx(rawRuntimeCtx)
        : undefined;

    let modelfileNumCtx: number | undefined;
    let maxContextLength: number | undefined;

    const showTarget = (model && model.trim()) || activeModel?.name;

    if (showTarget) {
      try {
        const showResponse = await fetch(`${cleanUrl}/api/show`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: showTarget }),
          signal: createSignal(timeoutMs),
        });

        if (showResponse.ok) {
          const showData = (await showResponse.json()) as {
            parameters?: string;
            model_info?: Record<string, unknown>;
          };
          modelfileNumCtx = parseOllamaModelfileNumCtx(showData.parameters);
          maxContextLength = extractOllamaMaxContextLength(showData.model_info);
        }
      } catch {
        // Non-fatal: /api/ps is the primary runtime truth.
      }
    }

    return {
      reachable: true,
      baseUrl: cleanUrl,
      runningModels,
      activeModel,
      runtimeNumCtx,
      modelfileNumCtx,
      maxContextLength,
      effectiveNumCtx: runtimeNumCtx ?? modelfileNumCtx,
    };
  } catch (error) {
    return {
      reachable: false,
      baseUrl: cleanUrl,
      runningModels: [],
      error: error instanceof Error ? error.message : 'Unable to reach Ollama',
    };
  }
}

async function resolveFirstInstalledOllamaModel(cleanUrl: string, timeoutMs = 4000): Promise<string | undefined> {
  try {
    const tagsRes = await fetch(`${cleanUrl}/api/tags`, { signal: createSignal(timeoutMs) });

    if (!tagsRes.ok) {
      return undefined;
    }

    const tagsData = (await tagsRes.json()) as { models?: Array<{ name?: string }> };

    return tagsData.models?.[0]?.name;
  } catch {
    return undefined;
  }
}

export async function applyOllamaContextLength(
  baseUrl: string,
  requestedModel: string | undefined,
  numCtxInput: number,
  keepAlive = '30m',
  timeoutMs = 30_000,
): Promise<OllamaApplyResult> {
  const cleanUrl = baseUrl.replace(/\/+$/, '');
  const appliedNumCtx = normalizeOllamaNumCtx(numCtxInput);

  const initialState = await readOllamaRuntimeState(cleanUrl, requestedModel, Math.min(timeoutMs, 4000));

  if (!initialState.reachable) {
    return {
      ok: false,
      baseUrl: cleanUrl,
      model: requestedModel || '',
      appliedNumCtx,
      runningModels: [],
      error: initialState.error || 'Ollama is not reachable',
    };
  }

  let targetModel = requestedModel?.trim();

  if (!targetModel || initialState.activeModel?.name) {
    if (!targetModel) {
      targetModel = initialState.activeModel?.name || (await resolveFirstInstalledOllamaModel(cleanUrl));
    }
  }

  if (!targetModel) {
    return {
      ok: false,
      baseUrl: cleanUrl,
      model: '',
      appliedNumCtx,
      runningModels: initialState.runningModels,
      error: 'No Ollama model available to apply context length.',
    };
  }

  const sendPreload = async (modelName: string) =>
    fetch(`${cleanUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelName,
        prompt: '',
        stream: false,
        keep_alive: keepAlive,
        options: {
          num_ctx: appliedNumCtx,
        },
      }),
      signal: createSignal(timeoutMs),
    });

  try {
    let preloadRes = await sendPreload(targetModel);

    // If UI placeholder/stale model wasn't found in Ollama, try active running or first installed model.
    if (preloadRes.status === 404) {
      const fallbackModel = initialState.activeModel?.name || (await resolveFirstInstalledOllamaModel(cleanUrl));

      if (fallbackModel && fallbackModel !== targetModel) {
        targetModel = fallbackModel;
        preloadRes = await sendPreload(targetModel);
      }
    }

    if (!preloadRes.ok) {
      const errorText = await preloadRes.text().catch(() => '');

      return {
        ok: false,
        baseUrl: cleanUrl,
        model: targetModel,
        appliedNumCtx,
        runningModels: initialState.runningModels,
        error: errorText || `Ollama returned HTTP ${preloadRes.status}`,
      };
    }

    const verifiedState = await readOllamaRuntimeState(cleanUrl, targetModel, 4000);

    return {
      ok: true,
      baseUrl: cleanUrl,
      model: targetModel,
      appliedNumCtx,
      verifiedNumCtx: verifiedState.runtimeNumCtx ?? appliedNumCtx,
      runningModels: verifiedState.runningModels,
    };
  } catch (error) {
    return {
      ok: false,
      baseUrl: cleanUrl,
      model: targetModel,
      appliedNumCtx,
      runningModels: initialState.runningModels,
      error: error instanceof Error ? error.message : 'Failed to update Ollama context length',
    };
  }
}
