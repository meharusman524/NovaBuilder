import { net, protocol, session, type Cookie } from 'electron';
import { createRequestHandler, type ServerBuild } from 'react-router';
import { BoltRouterContext, type BoltCloudflare } from '../../../app/lib/cloudflare-context';
import { DEFAULT_PORT, isDev } from './constants';
import { storeCookies } from './cookie';
import { resolveLoopbackIpv4Url } from './desktopRuntime';
import { getLastServerBuildError, resolveClientAssetsPath, serveAsset } from './serve';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderServerErrorHtml(title: string, details: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>NovaBuilder — Startup Error</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #0b0918; color: #f3f4f6; font-family: system-ui, -apple-system, sans-serif; padding: 24px; }
    .card { max-width: 560px; width: 100%; background: #141028; border: 1px solid rgba(167, 139, 250, 0.25); border-radius: 16px; padding: 24px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45); }
    h1 { margin: 0 0 8px; font-size: 18px; font-weight: 700; color: #fff; }
    p { margin: 0 0 14px; font-size: 13px; line-height: 1.5; color: #c4b5fd; }
    pre { margin: 0 0 18px; padding: 12px; border-radius: 10px; background: #0b0918; border: 1px solid rgba(255, 255, 255, 0.08); color: #fda4af; font-size: 12px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; }
    button { background: #7c3aed; color: #fff; border: 0; border-radius: 10px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
    button:hover { background: #6d28d9; }
  </style>
</head>
<body>
  <main class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>NovaBuilder encountered a local server error while rendering this window.</p>
    <pre>${escapeHtml(details)}</pre>
    <button type="button" onclick="window.location.reload()">Reload NovaBuilder</button>
  </main>
</body>
</html>`;
}

function buildRequestWithHeaders(req: Request, headers: Headers): Request {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return new Request(req.url, {
      method: req.method,
      headers,
    });
  }

  return new Request(req, { headers });
}

export interface ElectronHttpHandlerDeps {
  serverBuild: ServerBuild | undefined;
  devMode?: boolean;
  port?: string;
  env?: Record<string, string | undefined>;
  assetsPath?: string;
  getServerBuildError?: () => string | null;
  fetchForward?: (req: Request, init?: { bypassCustomProtocolHandlers?: boolean }) => Promise<Response>;
  serveAssetFn?: (req: Request, assetsPath: string) => Promise<Response | undefined>;
  getCookiesFn?: (url: string) => Promise<Cookie[]>;
  persistCookiesFn?: (cookies: Cookie[]) => Promise<void>;
  createRequestHandlerFn?: typeof createRequestHandler;
}

export function createElectronRequestHandler(deps: ElectronHttpHandlerDeps) {
  const {
    serverBuild,
    devMode = isDev,
    port = `${DEFAULT_PORT}`,
    env = process.env,
    assetsPath,
    getServerBuildError = getLastServerBuildError,
    fetchForward = (req, init) => net.fetch(req, init),
    serveAssetFn = serveAsset,
    getCookiesFn = (url) => session.defaultSession.cookies.get({ url }),
    persistCookiesFn = storeCookies,
    createRequestHandlerFn = createRequestHandler,
  } = deps;

  return async (req: Request): Promise<Response> => {
    console.log('Handling request for:', req.url);

    if (devMode) {
      console.log('Dev mode: forwarding to vite server');
      return await fetchForward(req, { bypassCustomProtocolHandlers: true });
    }

    try {
      const url = new URL(req.url);

      // Forward requests to specific local server ports (e.g. Ollama 11434, LM Studio 1234)
      if (url.port !== port) {
        const ipv4Url = resolveLoopbackIpv4Url(req.url);

        const forwardedReq =
          ipv4Url !== req.url
            ? req.method === 'GET' || req.method === 'HEAD'
              ? new Request(ipv4Url, { method: req.method, headers: req.headers })
              : new Request(ipv4Url, req)
            : req;
        console.log('Forwarding request to local server:', ipv4Url);

        return await fetchForward(forwardedReq, { bypassCustomProtocolHandlers: true });
      }

      // Always try to serve static client assets first
      const resolvedAssetsPath = assetsPath ?? resolveClientAssetsPath();
      const assetRes = await serveAssetFn(req, resolvedAssetsPath);

      if (assetRes) {
        console.log('Served asset:', req.url);
        return assetRes;
      }

      if (!serverBuild) {
        const details =
          getServerBuildError() ?? 'The embedded server build failed to load from the application package.';
        console.error('Server build unavailable for request:', { url: req.url, details });

        return new Response(renderServerErrorHtml('Server bundle unavailable', details), {
          status: 500,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }

      // Forward cookies scoped to the app request URL without mutating req.headers directly
      const cookies = await getCookiesFn(req.url);

      let handledReq = req;

      if (req.referrer || cookies.length > 0) {
        const nextHeaders = new Headers(req.headers);

        if (req.referrer && !nextHeaders.has('Referer')) {
          nextHeaders.set('Referer', req.referrer);
        }

        if (cookies.length > 0) {
          nextHeaders.set('Cookie', cookies.map((c) => `${c.name}=${c.value}`).join('; '));
          await persistCookiesFn(cookies);
        }

        handledReq = buildRequestWithHeaders(req, nextHeaders);
      }

      // Create request handler with the server build
      const handler = createRequestHandlerFn(serverBuild);
      console.log('Handling request with server build:', req.url);

      /*
       * Electron has no Workers bindings, but routes read `context.cloudflare.env`
       * unconditionally, so provide process.env and a no-op ExecutionContext.
       */
      const cloudflareContext = {
        env: env as unknown as Env,
        ctx: {
          waitUntil(promise: Promise<unknown>) {
            void Promise.resolve(promise).catch((waitErr) => {
              console.warn('Background waitUntil promise rejected:', waitErr);
            });
          },
          passThroughOnException() {
            return undefined;
          },
        } as unknown as ExecutionContext,
      } as BoltCloudflare;

      return await handler(handledReq, new BoltRouterContext(cloudflareContext, '127.0.0.1'));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error handling request:', {
        url: req.url,
        message,
        stack: err instanceof Error ? err.stack : undefined,
      });

      return new Response(renderServerErrorHtml('Internal server error', message), {
        status: 500,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
  };
}

export function registerHttpProtocol(serverBuild: ServerBuild | undefined) {
  protocol.handle('http', createElectronRequestHandler({ serverBuild }));
}
