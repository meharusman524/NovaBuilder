import path from 'node:path';
import { app, net, protocol, session } from 'electron';
import { createRequestHandler } from 'react-router';
import { BoltRouterContext, type BoltCloudflare } from '../../../app/lib/cloudflare-context';
import { DEFAULT_PORT, isDev } from './constants';
import { storeCookies } from './cookie';
import { serveAsset, type loadServerBuild } from './serve';

export function registerHttpProtocol(serverBuild: Awaited<ReturnType<typeof loadServerBuild>>) {
  protocol.handle('http', async (req) => {
    console.log('Handling request for:', req.url);

    if (isDev) {
      console.log('Dev mode: forwarding to vite server');
      return await net.fetch(req, { bypassCustomProtocolHandlers: true });
    }

    if (req.referrer) {
      req.headers.set('Referer', req.referrer);
    }

    try {
      const url = new URL(req.url);

      // Forward requests to specific local server ports (e.g. Ollama 11434, LM Studio 1234)
      if (url.port !== `${DEFAULT_PORT}`) {
        console.log('Forwarding request to local server:', req.url);
        return await net.fetch(req, { bypassCustomProtocolHandlers: true });
      }

      // Always try to serve asset first
      const assetPath = path.join(app.getAppPath(), 'build', 'client');
      const res = await serveAsset(req, assetPath);

      if (res) {
        console.log('Served asset:', req.url);
        return res;
      }

      // Forward cookies scoped to the app request URL
      const cookies = await session.defaultSession.cookies.get({ url: req.url });

      if (cookies.length > 0) {
        req.headers.set('Cookie', cookies.map((c) => `${c.name}=${c.value}`).join('; '));

        // Store all cookies
        await storeCookies(cookies);
      }

      // Create request handler with the server build
      const handler = createRequestHandler(serverBuild);
      console.log('Handling request with server build:', req.url);

      /*
       * Electron has no Workers bindings, but routes read `context.cloudflare.env`
       * unconditionally, so hand them an empty environment rather than undefined.
       */
      const result = await handler(req, new BoltRouterContext({} as BoltCloudflare, '127.0.0.1'));

      return result;
    } catch (err) {
      console.log('Error handling request:', {
        url: req.url,
        error:
          err instanceof Error
            ? {
                message: err.message,
                stack: err.stack,
                cause: err.cause,
              }
            : err,
      });

      const error = err instanceof Error ? err : new Error(String(err));

      return new Response(`Error handling request to ${req.url}: ${error.stack ?? error.message}`, {
        status: 500,
        headers: { 'content-type': 'text/plain' },
      });
    }
  });
}
