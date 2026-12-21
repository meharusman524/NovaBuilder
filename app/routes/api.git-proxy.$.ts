import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { validatePublicHttpUrl } from '~/lib/services/webTools.server';

const MAX_REDIRECTS = 4;

// Allowed headers to forward to the target server
const ALLOW_HEADERS = [
  'accept-encoding',
  'accept-language',
  'accept',
  'access-control-allow-origin',
  'authorization',
  'cache-control',
  'connection',
  'content-length',
  'content-type',
  'dnt',
  'pragma',
  'range',
  'referer',
  'user-agent',
  'x-authorization',
  'x-http-method-override',
  'x-requested-with',
];

// Headers to expose from the target server's response
const EXPOSE_HEADERS = [
  'accept-ranges',
  'age',
  'cache-control',
  'content-length',
  'content-language',
  'content-type',
  'date',
  'etag',
  'expires',
  'last-modified',
  'pragma',
  'server',
  'transfer-encoding',
  'vary',
  'x-github-request-id',
  'x-redirected-url',
];

function buildCorsHeaders(request: Request): Headers {
  const headers = new Headers();
  const requestOrigin = request.headers.get('origin');
  const appOrigin = new URL(request.url).origin;

  if (requestOrigin && requestOrigin === appOrigin) {
    headers.set('Access-Control-Allow-Origin', requestOrigin);
    headers.set('Vary', 'Origin');
  }

  headers.set('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  headers.set('Access-Control-Allow-Headers', ALLOW_HEADERS.join(', '));
  headers.set('Access-Control-Expose-Headers', EXPOSE_HEADERS.join(', '));

  return headers;
}

function validateGitTargetUrl(rawUrl: string): URL {
  const parsed = validatePublicHttpUrl(rawUrl);

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS Git remotes are allowed');
  }

  return parsed;
}

// Handle all HTTP methods
export async function action({ request, params }: ActionFunctionArgs) {
  return handleProxyRequest(request, params['*']);
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  return handleProxyRequest(request, params['*']);
}

async function handleProxyRequest(request: Request, path: string | undefined) {
  try {
    if (!path) {
      return Response.json({ error: 'Invalid proxy URL format' }, { status: 400 });
    }

    // Handle CORS preflight request
    if (request.method === 'OPTIONS') {
      const preflightHeaders = buildCorsHeaders(request);
      preflightHeaders.set('Access-Control-Max-Age', '86400');

      return new Response(null, {
        status: 204,
        headers: preflightHeaders,
      });
    }

    // Extract domain and remaining path
    const parts = path.match(/^([^/]+)\/?(.*)/);

    if (!parts) {
      return Response.json({ error: 'Invalid path format' }, { status: 400 });
    }

    const domain = parts[1];
    const remainingPath = parts[2] || '';

    // Reconstruct and validate the target URL (blocks private/local/metadata addresses)
    const url = new URL(request.url);

    let currentUrl: URL;

    try {
      currentUrl = validateGitTargetUrl(`https://${domain}/${remainingPath}${url.search}`);
    } catch (error) {
      return Response.json(
        { error: error instanceof Error ? error.message : 'Target Git host is not allowed' },
        { status: 400 },
      );
    }

    // Filter and prepare headers (never log Authorization or sensitive headers)
    const headers = new Headers();

    for (const header of ALLOW_HEADERS) {
      if (request.headers.has(header)) {
        headers.set(header, request.headers.get(header)!);
      }
    }

    if (!headers.has('user-agent') || !headers.get('user-agent')?.startsWith('git/')) {
      headers.set('User-Agent', 'git/@isomorphic-git/cors-proxy');
    }

    /*
     * `duplex` is required by undici/Node when streaming a request body, but it is
     * absent from the Cloudflare `RequestInit` type, so widen it locally.
     */
    const baseOptions: RequestInit & { duplex?: 'half' } = {
      method: request.method,
      headers,
      redirect: 'manual',
    };

    if (!['GET', 'HEAD'].includes(request.method)) {
      baseOptions.body = request.body;
      baseOptions.duplex = 'half';
    }

    let response: Response | undefined;
    let wasRedirected = false;

    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      headers.set('Host', currentUrl.host);
      response = await fetch(currentUrl.href, baseOptions);

      if (![301, 302, 303, 307, 308].includes(response.status)) {
        break;
      }

      const location = response.headers.get('location');

      if (!location || redirects === MAX_REDIRECTS) {
        await response.body?.cancel();
        return Response.json({ error: 'Too many redirects or invalid redirect target' }, { status: 502 });
      }

      await response.body?.cancel();

      try {
        const nextUrl = validateGitTargetUrl(new URL(location, currentUrl).href);

        // Do not forward Authorization credentials across origin boundaries.
        if (nextUrl.origin !== currentUrl.origin) {
          headers.delete('authorization');
          headers.delete('x-authorization');
        }

        currentUrl = nextUrl;
        wasRedirected = true;
      } catch {
        return Response.json({ error: 'Redirect target is not allowed' }, { status: 400 });
      }

      if (response.status === 303 && !['GET', 'HEAD'].includes(baseOptions.method || 'GET')) {
        baseOptions.method = 'GET';
        delete baseOptions.body;
        delete baseOptions.duplex;
      }
    }

    if (!response) {
      return Response.json({ error: 'Proxy request failed' }, { status: 502 });
    }

    const responseHeaders = buildCorsHeaders(request);

    for (const header of EXPOSE_HEADERS) {
      if (header === 'content-length') {
        continue;
      }

      if (response.headers.has(header)) {
        responseHeaders.set(header, response.headers.get(header)!);
      }
    }

    if (wasRedirected) {
      responseHeaders.set('x-redirected-url', currentUrl.href);
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error('Proxy error:', error instanceof Error ? error.message : 'Unknown error');
    return Response.json(
      {
        error: 'Proxy error',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}
