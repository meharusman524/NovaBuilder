import path from 'node:path';
import type { ServerBuild } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    getAppPath: () => '/app/resources/app.asar',
    isPackaged: true,
    getPath: () => '/tmp',
  },
  net: {
    fetch: vi.fn(async () => new Response('ok')),
  },
  protocol: {
    handle: vi.fn(),
  },
  session: {
    defaultSession: {
      cookies: {
        get: vi.fn(async () => []),
      },
    },
  },
}));

vi.mock('./cookie', () => ({
  storeCookies: vi.fn(async () => undefined),
}));

import { createElectronRequestHandler } from './http-protocol';
import { resolveClientAssetsPath, resolveServerBuildPath } from './serve';

describe('Electron packaged path resolution and HTTP protocol handler', () => {
  it('prefers app.asar.unpacked paths for server build and client assets', () => {
    const winAppPath = 'C:\\Program Files\\NovaBuilder\\resources\\app.asar';
    const winResources = 'C:\\Program Files\\NovaBuilder\\resources';

    const existingServer = path.join(
      'C:\\Program Files\\NovaBuilder\\resources\\app.asar.unpacked',
      'build',
      'server',
      'index.js',
    );

    const existingClient = path.join('C:\\Program Files\\NovaBuilder\\resources\\app.asar.unpacked', 'build', 'client');

    expect(resolveServerBuildPath(winAppPath, winResources, (candidate) => candidate === existingServer)).toBe(
      existingServer,
    );
    expect(resolveClientAssetsPath(winAppPath, winResources, (candidate) => candidate === existingClient)).toBe(
      existingClient,
    );

    const macAppPath = '/Applications/NovaBuilder.app/Contents/Resources/app.asar';
    const macResources = '/Applications/NovaBuilder.app/Contents/Resources';

    const macServer = path.join(
      '/Applications/NovaBuilder.app/Contents/Resources/app.asar.unpacked',
      'build',
      'server',
      'index.js',
    );

    expect(resolveServerBuildPath(macAppPath, macResources, (candidate) => candidate === macServer)).toBe(macServer);
  });

  it('does not crash when Request headers are immutable and provides cloudflare env/ctx', async () => {
    const captured: { cookie?: string | null; referer?: string | null; hasEnv?: boolean; hasCtx?: boolean } = {};
    const fakeServerBuild = {} as ServerBuild;

    const handler = createElectronRequestHandler({
      serverBuild: fakeServerBuild,
      devMode: false,
      port: '5173',
      env: { NODE_ENV: 'production', TEST_KEY: 'abc' },
      assetsPath: '/tmp/nonexistent-client',
      serveAssetFn: async () => undefined,
      getCookiesFn: async () => [{ name: 'session', value: 'xyz' } as never],
      persistCookiesFn: async () => undefined,
      createRequestHandlerFn: (() => {
        return async (
          req: Request,
          context: { cloudflare?: { env?: Record<string, string>; ctx?: { waitUntil?: unknown } } },
        ) => {
          captured.cookie = req.headers.get('Cookie');
          captured.referer = req.headers.get('Referer');
          captured.hasEnv = Boolean(context.cloudflare?.env && context.cloudflare.env.TEST_KEY === 'abc');
          captured.hasCtx = typeof context.cloudflare?.ctx?.waitUntil === 'function';

          return new Response('<html>NovaBuilder</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          });
        };
      }) as never,
    });

    const immutableReq = new Request('http://localhost:5173/');
    Object.defineProperty(immutableReq, 'referrer', { value: 'http://localhost:5173/home', configurable: true });
    vi.spyOn(immutableReq.headers, 'set').mockImplementation(() => {
      throw new TypeError('Headers are immutable');
    });

    const res = await handler(immutableReq);

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('NovaBuilder');
    expect(captured).toEqual({
      cookie: 'session=xyz',
      referer: 'http://localhost:5173/home',
      hasEnv: true,
      hasCtx: true,
    });
  });

  it('returns diagnostic HTML instead of plain text Internal server error when serverBuild is unavailable', async () => {
    const handler = createElectronRequestHandler({
      serverBuild: undefined,
      devMode: false,
      port: '5173',
      assetsPath: '/tmp/nonexistent-client',
      serveAssetFn: async () => undefined,
      getServerBuildError: () => 'Cannot find module build/server/index.js',
    });

    const res = await handler(new Request('http://localhost:5173/'));
    const body = await res.text();

    expect(res.status).toBe(500);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(body).toContain('Server bundle unavailable');
    expect(body).toContain('Cannot find module build/server/index.js');
    expect(body).toContain('Reload NovaBuilder');
  });
});
