import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BLOG_IMAGE_STYLES,
  DEFAULT_NEGATIVE_PROMPT,
  buildBlogImageFileName,
  buildBlogImagePrompt,
  checkImageEngineStatusDetail,
  dataUrlToBytes,
  generateBlogImage,
  renderBrandedCanvasImage,
  sanitizeImageSearchQuery,
} from '~/lib/blog/blogImageService';
import { action as blogImagesAction, loader as blogImagesLoader } from '~/routes/api.blog.images';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('self-contained blogImageService', () => {
  it('sanitizes prompts and builds framing-aware descriptions', () => {
    expect(sanitizeImageSearchQuery('  Next.js & AI: Tips!!  ')).toBe('Next js AI Tips');
    expect(sanitizeImageSearchQuery('a'.repeat(160)).length).toBe(120);

    const coverPrompt = buildBlogImagePrompt('edge caching', 'editorial-photo', 'cover');
    const sectionPrompt = buildBlogImagePrompt('edge caching', 'tech-3d', 'section');

    expect(coverPrompt).toContain('wide landscape hero banner composition');
    expect(sectionPrompt).toContain('clean horizontal article section visual');
    expect(sectionPrompt).toContain('3D abstract technology render');
  });

  it('builds consistent .jpg file names for covers and numbered sections', () => {
    expect(buildBlogImageFileName('My Fast Guide!', 'cover')).toBe('my-fast-guide-cover.jpg');
    expect(buildBlogImageFileName('My Fast Guide!', 'section', 2)).toBe('my-fast-guide-sec-2.jpg');
    expect(buildBlogImageFileName('', 'section', 0)).toBe('article-sec-1.jpg');
  });

  it('renders a self-contained offline data URL graphic with zero external references', () => {
    const dataUrl = renderBrandedCanvasImage({
      prompt: 'Zero Friction Offline Blog Engine',
      style: 'tech-3d',
      mode: 'cover',
      seed: 123,
      category: 'Engineering',
    });

    expect(dataUrl.startsWith('data:image/')).toBe(true);
    expect(dataUrl).not.toContain('pollinations');
    expect(dataUrl).not.toContain('http://');
    expect(dataUrl).not.toContain('https://');
    expect(dataUrlToBytes(dataUrl)?.byteLength).toBeGreaterThan(100);
  });

  it('falls back seamlessly to instant offline canvas generation when local engine is unavailable', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await generateBlogImage({
      prompt: 'Local First Apps',
      slug: 'local-first-apps',
      style: 'flat-diagram',
      mode: 'section',
      sectionIndex: 1,
      saveToProject: false,
    });

    expect(result.source).toBe('canvas');
    expect(result.dataUrl.startsWith('data:image/')).toBe(true);
    expect(result.dataUrl).not.toContain('pollinations');

    // Ensures only relative loopback API route was probed — never an external image host.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/blog/images');
  });

  it('routes api.blog.images GET & POST status checks strictly to 127.0.0.1:7865 and returns clean canvas fallback when down', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    vi.stubGlobal('fetch', fetchMock);

    const getRes = await blogImagesLoader();

    const getJson = (await getRes.json()) as {
      status: string;
      engineReady: boolean;
      endpoint: string;
      checkedPath: string | null;
      localOnly: boolean;
    };
    expect(getRes.status).toBe(200);
    expect(getJson).toMatchObject({
      status: 'standard',
      engineReady: false,
      endpoint: 'http://127.0.0.1:7865',
      checkedPath: null,
      localOnly: true,
    });

    const statusRes = await blogImagesAction({
      request: new Request('http://localhost:3000/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'status' }),
      }),
    } as never);

    const statusJson = (await statusRes.json()) as {
      status: string;
      engineReady: boolean;
      endpoint: string;
      localOnly: boolean;
    };
    expect(statusRes.status).toBe(200);
    expect(statusJson.status).toBe('standard');
    expect(statusJson.engineReady).toBe(false);
    expect(statusJson.endpoint).toBe('http://127.0.0.1:7865');
    expect(statusJson.localOnly).toBe(true);

    const genRes = await blogImagesAction({
      request: new Request('http://localhost:3000/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate', query: 'Offline blog guide', mode: 'cover' }),
      }),
    } as never);

    const genJson = (await genRes.json()) as { available: boolean; fallback: string };
    expect(genRes.status).toBe(200);
    expect(genJson.available).toBe(false);
    expect(genJson.fallback).toBe('canvas');

    for (const [url] of fetchMock.mock.calls) {
      expect(String(url).startsWith('http://127.0.0.1:7865/')).toBe(true);
    }
  });

  it('reports engineReady=true with checkedPath=/sdapi/v1/sd-models or /health fallback when 127.0.0.1:7865 responds', async () => {
    const modelsFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).toBe('http://127.0.0.1:7865/sdapi/v1/sd-models');

      return {
        ok: true,
        status: 200,
        json: async () => [{ title: 'sd_turbo_q4_0.gguf' }],
      } as Response;
    });
    vi.stubGlobal('fetch', modelsFetch);

    const res1 = await blogImagesLoader();

    const json1 = (await res1.json()) as {
      status: string;
      engineReady: boolean;
      endpoint: string;
      checkedPath: string;
      modelCount: number;
    };
    expect(json1).toMatchObject({
      status: 'ready',
      engineReady: true,
      endpoint: 'http://127.0.0.1:7865',
      checkedPath: '/sdapi/v1/sd-models',
      modelCount: 1,
    });

    const healthFallbackFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.endsWith('/sdapi/v1/sd-models')) {
        return { ok: false, status: 404 } as Response;
      }

      if (url.endsWith('/health')) {
        return { ok: true, status: 200 } as Response;
      }

      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', healthFallbackFetch);

    const res2 = await blogImagesLoader();
    const json2 = (await res2.json()) as { status: string; engineReady: boolean; checkedPath: string };
    expect(json2).toMatchObject({
      status: 'ready',
      engineReady: true,
      checkedPath: '/health',
    });
  });

  it('returns detailed status via checkImageEngineStatusDetail over HTTP probe', async () => {
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: 'ready',
          endpoint: 'http://127.0.0.1:7865',
          checkedPath: '/sdapi/v1/sd-models',
          checkedAt: '2026-12-18T00:00:00.000Z',
        }),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const detail = await checkImageEngineStatusDetail({ allowHttpProbe: true });
    expect(detail).toMatchObject({
      status: 'ready',
      endpoint: 'http://127.0.0.1:7865',
      checkedPath: '/sdapi/v1/sd-models',
      via: 'http-probe',
    });
  });

  it('sends optimal SD-Turbo Q4_0 parameters (steps: 4, cfg_scale: 1.0, euler_a, 768x432 cover, 512x512 inline)', async () => {
    const capturedPayloads: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith('/sdapi/v1/sd-models') || url.endsWith('/health')) {
        return { ok: true, status: 200 } as Response;
      }

      if (url.endsWith('/sdapi/v1/txt2img')) {
        capturedPayloads.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
        return {
          ok: true,
          status: 200,
          json: async () => ({ images: ['aW1hZ2U='] }),
        } as Response;
      }

      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await blogImagesAction({
      request: new Request('http://localhost:3000/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate', query: 'Modern workspace', mode: 'cover', seed: 7 }),
      }),
    } as never);

    await blogImagesAction({
      request: new Request('http://localhost:3000/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate', query: 'Diagram visual', mode: 'section', seed: 9 }),
      }),
    } as never);

    expect(capturedPayloads).toHaveLength(2);
    expect(capturedPayloads[0]).toMatchObject({
      width: 768,
      height: 432,
      steps: 4,
      cfg_scale: 1.0,
      sampler_name: 'euler_a',
      seed: 7,
    });
    expect(capturedPayloads[1]).toMatchObject({
      width: 512,
      height: 512,
      steps: 4,
      cfg_scale: 1.0,
      sampler_name: 'euler_a',
      seed: 9,
    });
  });

  it('preserves existing JPEG data URLs without unnecessary re-encoding', async () => {
    const { convertDataUrlToJpegDataUrl } = await import('~/lib/blog/blogImageService');
    const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    expect(await convertDataUrlToJpegDataUrl(jpeg)).toBe(jpeg);
  });

  it('skips /api/blog/images completely when engineMode is explicitly canvas', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await generateBlogImage({
      prompt: 'Canvas Only Graphic',
      slug: 'canvas-only',
      style: 'minimal-illustration',
      mode: 'cover',
      engineMode: 'canvas',
      saveToProject: false,
    });

    expect(result.source).toBe('canvas');
    expect(result.dataUrl.startsWith('data:image/')).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws an explicit error instead of silently falling back to canvas when engineMode is local-engine and engine fails', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        available: false,
        status: 'standard',
        fallback: 'canvas',
        error: 'Local AI image engine is not running yet on 127.0.0.1:7865.',
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      generateBlogImage({
        prompt: 'Strict Local AI Test',
        slug: 'strict-local-ai',
        style: 'editorial-photo',
        mode: 'cover',
        engineMode: 'local-engine',
        saveToProject: false,
      }),
    ).rejects.toThrow('Local AI image engine is not running yet');
  });

  it('applies model-specific steps, cfg_scale, and sampler_name for RealVisXL Lightning and LCM models', async () => {
    const capturedPayloads: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith('/sdapi/v1/sd-models')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ title: 'realvisxl-v5.0-lightning-Q4_K_S.gguf' }],
        } as Response;
      }

      if (url.endsWith('/sdapi/v1/txt2img')) {
        capturedPayloads.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);

        return {
          ok: true,
          status: 200,
          json: async () => ({ images: ['aW1hZ2U='] }),
        } as Response;
      }

      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await blogImagesAction({
      request: new Request('http://localhost:3000/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate', query: 'Photorealistic desk', mode: 'cover', seed: 11 }),
      }),
    } as never);

    await blogImagesAction({
      request: new Request('http://localhost:3000/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate',
          query: 'Editorial sketch',
          mode: 'section',
          modelFilename: 'dreamshaper-7-lcm-q4_0.gguf',
          seed: 12,
        }),
      }),
    } as never);

    expect(capturedPayloads[0]).toMatchObject({
      steps: 6,
      cfg_scale: 1.5,
      sampler_name: 'euler',
    });
    expect(capturedPayloads[1]).toMatchObject({
      steps: 6,
      cfg_scale: 1.5,
      sampler_name: 'lcm',
    });
  });

  it('exposes 8 visual styles with preview swatch gradients and orbs', () => {
    expect(BLOG_IMAGE_STYLES).toHaveLength(8);

    for (const style of BLOG_IMAGE_STYLES) {
      expect(style.swatchGradient).toContain('linear-gradient');
      expect(style.swatchOrb).toContain('radial-gradient');
    }

    expect(DEFAULT_NEGATIVE_PROMPT).toContain('watermark');
  });

  it('applies qualityPreset, aspectRatio, and negativePrompt in api.blog.images', async () => {
    const capturedPayloads: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith('/sdapi/v1/sd-models') || url.endsWith('/health')) {
        return { ok: true, status: 200 } as Response;
      }

      if (url.endsWith('/sdapi/v1/txt2img')) {
        capturedPayloads.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);

        return {
          ok: true,
          status: 200,
          json: async () => ({ images: ['aW1hZ2U='] }),
        } as Response;
      }

      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await blogImagesAction({
      request: new Request('http://localhost:3000/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate',
          query: 'Moody studio desk',
          style: 'cinematic-moody',
          mode: 'cover',
          qualityPreset: 'balanced',
          aspectRatio: 'og-191-1',
          negativePrompt: 'logo, frame, watermark',
          seed: 42,
        }),
      }),
    } as never);

    await blogImagesAction({
      request: new Request('http://localhost:3000/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate',
          query: 'Square neon graphic',
          style: 'neon-cyber',
          mode: 'cover',
          qualityPreset: 'detailed',
          aspectRatio: 'square-1-1',
          seed: 43,
        }),
      }),
    } as never);

    expect(capturedPayloads[0]).toMatchObject({
      width: 768,
      height: 400,
      steps: 6,
      cfg_scale: 1.3,
      negative_prompt: 'logo, frame, watermark',
      seed: 42,
    });
    expect(capturedPayloads[1]).toMatchObject({
      width: 512,
      height: 512,
      steps: 8,
      cfg_scale: 1.5,
      seed: 43,
    });
  });

  it('returns aborted=true when api.blog.images caller aborts and throws AbortError in generateBlogImage', async () => {
    const callerController = new AbortController();

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith('/sdapi/v1/sd-models') || url.endsWith('/health')) {
        return { ok: true, status: 200 } as Response;
      }

      if (url.endsWith('/sdapi/v1/txt2img')) {
        callerController.abort();

        return new Promise<Response>((_resolve, reject) => {
          const onAbort = () => {
            const err = new Error('The operation was aborted.');
            err.name = 'AbortError';
            reject(err);
          };

          if (init?.signal?.aborted) {
            onAbort();
          } else {
            init?.signal?.addEventListener('abort', onAbort, { once: true });
          }
        });
      }

      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const apiRes = await blogImagesAction({
      request: new Request('http://localhost:3000/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate', query: 'Cancel me', mode: 'cover' }),
        signal: callerController.signal,
      }),
    } as never);

    const apiJson = (await apiRes.json()) as { available: boolean; aborted?: boolean; fallback: string };
    expect(apiJson).toMatchObject({
      available: false,
      aborted: true,
      fallback: 'canvas',
    });

    const clientController = new AbortController();
    clientController.abort();

    await expect(
      generateBlogImage({
        prompt: 'Cancelled client request',
        slug: 'cancelled-client-request',
        mode: 'cover',
        engineMode: 'auto',
        saveToProject: false,
        signal: clientController.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
