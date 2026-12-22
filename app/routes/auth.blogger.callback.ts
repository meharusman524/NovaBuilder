import crypto from 'node:crypto';
import type { LoaderFunctionArgs } from 'react-router';
import {
  buildBloggerSessionCookieHeader,
  buildBloggerStateCookieHeader,
  consumeBloggerOAuthStateDetails,
  getBloggerEnv,
  getBloggerRedirectUri,
  isBloggerHttpsRequest,
  readBloggerCookies,
  renderBloggerOAuthCallbackHtml,
  saveBloggerSession,
} from '~/lib/.server/blog/bloggerOAuth';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('auth.blogger.callback');

export async function loader({ request, context }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const oauthError = url.searchParams.get('error') ?? undefined;
  const code = url.searchParams.get('code') ?? undefined;
  const state = url.searchParams.get('state') ?? undefined;
  const { stateNonce, configId: cookieConfigId } = readBloggerCookies(request);

  const stateResult = !oauthError && code ? consumeBloggerOAuthStateDetails(state, stateNonce) : { valid: false };
  const resolvedConfigId = stateResult.configId || cookieConfigId;

  const env = getBloggerEnv(
    context?.cloudflare?.env as unknown as Record<string, unknown> | undefined,
    request,
    resolvedConfigId,
  );

  const isHttps = isBloggerHttpsRequest(env.appUrl, request);
  const redirectUri = getBloggerRedirectUri(env.appUrl);
  const clearStateCookieHeader = buildBloggerStateCookieHeader('', 0, isHttps);

  if (oauthError || !code || !stateResult.valid) {
    const headers = new Headers({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', clearStateCookieHeader);

    return new Response(renderBloggerOAuthCallbackHtml(false, oauthError || 'Invalid or expired Google OAuth state.'), {
      status: 400,
      headers,
    });
  }

  if (!env.configured) {
    const headers = new Headers({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', clearStateCookieHeader);

    return new Response(
      renderBloggerOAuthCallbackHtml(false, 'Google Blogger OAuth credentials are not configured on the server.'),
      { status: 500, headers },
    );
  }

  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: env.clientId,
        client_secret: env.clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
    });

    const tokenData = (await tokenResponse.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!tokenResponse.ok || !tokenData.access_token) {
      if (tokenData.error === 'redirect_uri_mismatch') {
        throw new Error(
          `Google rejected the redirect URI. Add "${redirectUri}" to Authorized Redirect URIs in Google Cloud Console.`,
        );
      }

      throw new Error(tokenData.error_description || tokenData.error || 'Google token exchange failed.');
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveBloggerSession(sessionId, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresInSec: tokenData.expires_in,
      configId: resolvedConfigId,
    });

    const headers = new Headers({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', clearStateCookieHeader);
    headers.append('Set-Cookie', buildBloggerSessionCookieHeader(sessionId, 30 * 24 * 60 * 60, isHttps));

    return new Response(renderBloggerOAuthCallbackHtml(true), { status: 200, headers });
  } catch (error) {
    logger.debug('Blogger OAuth callback exchange failed', error instanceof Error ? error.message : 'unknown error');

    const headers = new Headers({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', clearStateCookieHeader);

    return new Response(
      renderBloggerOAuthCallbackHtml(
        false,
        error instanceof Error ? error.message : 'Failed to exchange Google authorization code.',
      ),
      { status: 500, headers },
    );
  }
}
