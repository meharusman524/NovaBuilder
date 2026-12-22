import crypto from 'node:crypto';
import type { ActionFunctionArgs } from 'react-router';
import { toApiErrorResponse, ValidationError } from '~/lib/.server/api/errors';
import { readJsonBody } from '~/lib/.server/api/read-body';
import {
  buildBloggerConfigCookieHeader,
  buildBloggerSessionCookieHeader,
  deleteBloggerCustomConfig,
  deleteBloggerSession,
  getBloggerEnv,
  getBloggerRedirectUri,
  isAllowedBloggerOrigin,
  isBloggerHttpsRequest,
  readBloggerCookies,
  saveBloggerCustomConfig,
} from '~/lib/.server/blog/bloggerOAuth';

interface BloggerOAuthConfigRequestBody {
  action?: unknown;
  clientId?: unknown;
  clientSecret?: unknown;
  apiKey?: unknown;
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST' && request.method !== 'DELETE') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const cfEnv = context?.cloudflare?.env as unknown as Record<string, unknown> | undefined;
  const baseEnv = getBloggerEnv(cfEnv, request);
  const originHeader = request.headers.get('Origin');

  if (!isAllowedBloggerOrigin(originHeader, baseEnv.appUrl)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 });
  }

  const isHttps = isBloggerHttpsRequest(baseEnv.appUrl, request);
  const { configId, sessionId } = readBloggerCookies(request);

  if (request.method === 'DELETE') {
    deleteBloggerCustomConfig(configId);
    deleteBloggerSession(sessionId);

    const nextEnv = getBloggerEnv(cfEnv, request);

    const headers = new Headers({
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', buildBloggerConfigCookieHeader('', 0, isHttps));
    headers.append('Set-Cookie', buildBloggerSessionCookieHeader('', 0, isHttps));

    return new Response(
      JSON.stringify({
        ok: true,
        configured: nextEnv.configured,
        usingCustomCredentials: false,
        hasApiKey: Boolean(nextEnv.apiKey),
        callbackUrl: getBloggerRedirectUri(nextEnv.appUrl),
      }),
      { status: 200, headers },
    );
  }

  try {
    const body = await readJsonBody<BloggerOAuthConfigRequestBody>(request, { maxBytes: 16 * 1024 });

    if (body.action === 'clear') {
      deleteBloggerCustomConfig(configId);
      deleteBloggerSession(sessionId);

      const nextEnv = getBloggerEnv(cfEnv, request);

      const headers = new Headers({
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      headers.append('Set-Cookie', buildBloggerConfigCookieHeader('', 0, isHttps));
      headers.append('Set-Cookie', buildBloggerSessionCookieHeader('', 0, isHttps));

      return new Response(
        JSON.stringify({
          ok: true,
          configured: nextEnv.configured,
          usingCustomCredentials: false,
          hasApiKey: Boolean(nextEnv.apiKey),
          callbackUrl: getBloggerRedirectUri(nextEnv.appUrl),
        }),
        { status: 200, headers },
      );
    }

    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
    const clientSecret = typeof body.clientSecret === 'string' ? body.clientSecret.trim() : '';
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';

    if (!clientId || clientId.length > 256 || /\s/.test(clientId)) {
      throw new ValidationError('Enter a valid Google OAuth Client ID (without spaces).');
    }

    if (!clientSecret || clientSecret.length > 256 || /\s/.test(clientSecret)) {
      throw new ValidationError('Enter a valid Google OAuth Client Secret (without spaces).');
    }

    if (apiKey && (apiKey.length > 256 || /\s/.test(apiKey))) {
      throw new ValidationError('Enter a valid Google Blogger API Key (without spaces).');
    }

    const nextConfigId = configId || crypto.randomBytes(32).toString('hex');
    saveBloggerCustomConfig(nextConfigId, {
      clientId,
      clientSecret,
      apiKey: apiKey || undefined,
    });

    // Clear stale OAuth session tokens if client credentials changed
    deleteBloggerSession(sessionId);

    const updatedEnv = getBloggerEnv(cfEnv, request, nextConfigId);

    const headers = new Headers({
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', buildBloggerConfigCookieHeader(nextConfigId, 30 * 24 * 60 * 60, isHttps));
    headers.append('Set-Cookie', buildBloggerSessionCookieHeader('', 0, isHttps));

    return new Response(
      JSON.stringify({
        ok: true,
        configured: updatedEnv.configured,
        usingCustomCredentials: updatedEnv.usingCustomCredentials,
        hasApiKey: Boolean(updatedEnv.apiKey),
        callbackUrl: getBloggerRedirectUri(updatedEnv.appUrl),
      }),
      { status: 200, headers },
    );
  } catch (error) {
    if (error instanceof ValidationError) {
      return toApiErrorResponse(error);
    }

    return Response.json({ error: 'Failed to save Google Blogger OAuth credentials.' }, { status: 400 });
  }
}
