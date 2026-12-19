import type { ActionFunctionArgs } from 'react-router';
import {
  buildBlogImagePrompt,
  sanitizeImageSearchQuery,
  type BlogImageStyle,
  type ImageEngineStatus,
} from '~/lib/blog/blogImagePrompts';

const jsonOk = (data: unknown, status = 200) => Response.json(data, { status });
const jsonError = (message: string, status = 400) => Response.json({ message, error: message }, { status });

/*
 * Strictly loopback-only endpoint for the optional built-in local Electron SD engine.
 * Never accepts user-supplied hosts or makes any external network calls.
 */
export const LOCAL_ENGINE_ORIGIN = 'http://127.0.0.1:7865';

export interface LocalEngineProbeResult {
  ready: boolean;
  endpoint: string;
  checkedPath: '/sdapi/v1/sd-models' | '/health' | null;
  modelCount?: number;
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

      if (typeof modelsRes.json === 'function') {
        try {
          const parsed = (await modelsRes.json()) as unknown;

          if (Array.isArray(parsed)) {
            modelCount = parsed.length;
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
}): Promise<string | null> {
  // Optimal SD-Turbo Q4_0 settings: fast 4-step euler_a inference with cfg_scale 1.0.
  const width = options.mode === 'cover' ? 768 : 512;
  const height = options.mode === 'cover' ? 432 : 512;
  const seed = Number.isFinite(options.seed) ? Math.floor(options.seed!) : -1;
  const fullPrompt = buildBlogImagePrompt(options.prompt, options.style, options.mode);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);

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
        steps: 4,
        cfg_scale: 1.0,
        sampler_name: 'euler_a',
        seed,
      }),
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as { images?: string[] };
    const first = Array.isArray(payload.images) ? payload.images[0] : undefined;

    if (!first || typeof first !== 'string') {
      return null;
    }

    return first.startsWith('data:image/') ? first : `data:image/png;base64,${first}`;
  } catch {
    return null;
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

  const mode = body.mode === 'section' ? 'section' : 'cover';
  const style = body.style ?? 'editorial-photo';

  const probe = await probeLocalEngine();

  if (probe.ready) {
    const dataUrl = await generateWithLocalEngine({
      prompt: query,
      style,
      mode,
      seed: body.seed,
    });

    if (dataUrl) {
      return jsonOk({
        available: true,
        status: 'ready' satisfies ImageEngineStatus,
        source: 'local-engine',
        dataUrl,
      });
    }
  }

  return jsonOk({
    available: false,
    status: 'standard' satisfies ImageEngineStatus,
    fallback: 'canvas',
  });
}
