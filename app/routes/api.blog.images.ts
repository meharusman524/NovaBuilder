import type { ActionFunctionArgs } from 'react-router';
import {
  buildBlogImagePrompt,
  sanitizeImageSearchQuery,
  type BlogImageStyle,
  type ImageEngineMode,
  type ImageEngineStatus,
} from '~/lib/blog/blogImagePrompts';
import { getInferencePresetForModel } from '~/lib/blog/localModelCatalog';

const jsonOk = (data: unknown, status = 200) => Response.json(data, { status });
const jsonError = (message: string, status = 400) => Response.json({ message, error: message }, { status });

/*
 * Strictly loopback-only endpoint for the optional built-in local Electron SD engine.
 * Never accepts user-supplied hosts or makes any external network calls.
 */
export const LOCAL_ENGINE_ORIGIN = 'http://127.0.0.1:7865';

const LOCAL_GENERATION_TIMEOUT_MS = 180_000;

export interface LocalEngineProbeResult {
  ready: boolean;
  endpoint: string;
  checkedPath: '/sdapi/v1/sd-models' | '/health' | null;
  modelCount?: number;
  activeModelTitle?: string;
}

async function probeLocalEngine(): Promise<LocalEngineProbeResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 800);

  try {
    const modelsRes = await fetch(`${LOCAL_ENGINE_ORIGIN}/sdapi/v1/sd-models`, {
      method: 'GET',
      signal: controller.signal,
    });

    if (modelsRes.ok) {
      let modelCount: number | undefined;
      let activeModelTitle: string | undefined;

      if (typeof modelsRes.json === 'function') {
        try {
          const parsed = (await modelsRes.json()) as unknown;

          if (Array.isArray(parsed)) {
            modelCount = parsed.length;

            const first = parsed[0] as { title?: unknown; model_name?: unknown } | undefined;

            if (first && typeof first.title === 'string' && first.title.trim()) {
              activeModelTitle = first.title.trim();
            } else if (first && typeof first.model_name === 'string' && first.model_name.trim()) {
              activeModelTitle = first.model_name.trim();
            }
          }
        } catch {
          // Plain 200 OK without JSON body is still valid readiness.
        }
      }

      return {
        ready: true,
        endpoint: LOCAL_ENGINE_ORIGIN,
        checkedPath: '/sdapi/v1/sd-models',
        ...(modelCount !== undefined ? { modelCount } : {}),
        ...(activeModelTitle ? { activeModelTitle } : {}),
      };
    }

    const healthRes = await fetch(`${LOCAL_ENGINE_ORIGIN}/health`, {
      method: 'GET',
      signal: controller.signal,
    });

    if (healthRes.ok) {
      return {
        ready: true,
        endpoint: LOCAL_ENGINE_ORIGIN,
        checkedPath: '/health',
      };
    }

    return {
      ready: false,
      endpoint: LOCAL_ENGINE_ORIGIN,
      checkedPath: null,
    };
  } catch {
    return {
      ready: false,
      endpoint: LOCAL_ENGINE_ORIGIN,
      checkedPath: null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function buildStatusPayload() {
  const probe = await probeLocalEngine();
  const status: ImageEngineStatus = probe.ready ? 'ready' : 'standard';

  return {
    status,
    engineReady: probe.ready,
    endpoint: probe.endpoint,
    checkedPath: probe.checkedPath,
    ...(probe.modelCount !== undefined ? { modelCount: probe.modelCount } : {}),
    localOnly: true,
    checkedAt: new Date().toISOString(),
  };
}

export async function loader() {
  return jsonOk(await buildStatusPayload());
}

async function generateWithLocalEngine(options: {
  prompt: string;
  style: BlogImageStyle;
  mode: 'cover' | 'section';
  seed?: number;
  modelFilename?: string;
}): Promise<{ dataUrl: string | null; error?: string }> {
  const preset = getInferencePresetForModel(options.modelFilename);
  const width = options.mode === 'cover' ? 768 : 512;
  const height = options.mode === 'cover' ? 432 : 512;
  const seed = Number.isFinite(options.seed) ? Math.floor(options.seed!) : -1;
  const fullPrompt = buildBlogImagePrompt(options.prompt, options.style, options.mode);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LOCAL_GENERATION_TIMEOUT_MS);

  try {
    const response = await fetch(`${LOCAL_ENGINE_ORIGIN}/sdapi/v1/txt2img`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        prompt: fullPrompt,
        negative_prompt: 'text, watermark, signature, blurry, low quality, distorted',
        width,
        height,
        steps: preset.steps,
        cfg_scale: preset.cfgScale,
        sampler_name: preset.samplerName,
        seed,
      }),
    });

    if (!response.ok) {
      let detail = '';

      if (typeof response.text === 'function') {
        try {
          detail = (await response.text()).slice(0, 180).trim();
        } catch {
          // Ignore unreadable body.
        }
      }

      return {
        dataUrl: null,
        error: `Local AI engine returned HTTP ${response.status}${detail ? `: ${detail}` : ''}.`,
      };
    }

    const payload = (await response.json()) as { images?: string[]; detail?: string; error?: string };
    const first = Array.isArray(payload.images) ? payload.images[0] : undefined;

    if (!first || typeof first !== 'string') {
      return {
        dataUrl: null,
        error: payload.error || payload.detail || 'Local AI engine returned no image data.',
      };
    }

    return {
      dataUrl: first.startsWith('data:image/') ? first : `data:image/png;base64,${first}`,
    };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === 'AbortError';
    return {
      dataUrl: null,
      error: isAbort
        ? 'Local AI engine took longer than 3 minutes on CPU and timed out.'
        : error instanceof Error
          ? error.message
          : 'Failed to reach local AI engine.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return jsonError('Method not allowed.', 405);
  }

  let body: {
    action?: string;
    query?: string;
    mode?: 'cover' | 'section';
    style?: BlogImageStyle;
    seed?: number;
    engineMode?: ImageEngineMode;
    modelFilename?: string;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError('Invalid JSON request body.', 400);
  }

  if (body.action === 'status') {
    return jsonOk(await buildStatusPayload());
  }

  const query = sanitizeImageSearchQuery(typeof body.query === 'string' ? body.query : '');

  if (!query) {
    return jsonError('Enter a description to generate an image.', 400);
  }

  const engineMode: ImageEngineMode =
    body.engineMode === 'canvas' || body.engineMode === 'local-engine' ? body.engineMode : 'auto';

  if (engineMode === 'canvas') {
    return jsonOk({
      available: false,
      status: 'standard' satisfies ImageEngineStatus,
      source: 'canvas',
      fallback: 'canvas',
    });
  }

  const mode = body.mode === 'section' ? 'section' : 'cover';
  const style = body.style ?? 'editorial-photo';

  const probe = await probeLocalEngine();

  if (probe.ready) {
    const modelHint =
      typeof body.modelFilename === 'string' && body.modelFilename.trim()
        ? body.modelFilename.trim()
        : probe.activeModelTitle;
    const result = await generateWithLocalEngine({
      prompt: query,
      style,
      mode,
      seed: body.seed,
      modelFilename: modelHint,
    });

    if (result.dataUrl) {
      return jsonOk({
        available: true,
        status: 'ready' satisfies ImageEngineStatus,
        source: 'local-engine',
        dataUrl: result.dataUrl,
      });
    }

    return jsonOk({
      available: false,
      status: 'ready' satisfies ImageEngineStatus,
      fallback: 'canvas',
      error: result.error,
    });
  }

  return jsonOk({
    available: false,
    status: 'standard' satisfies ImageEngineStatus,
    fallback: 'canvas',
    error: 'Local AI image engine is not running yet on 127.0.0.1:7865.',
  });
}
