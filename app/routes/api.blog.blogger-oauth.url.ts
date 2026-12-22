import type { LoaderFunctionArgs } from 'react-router';
import {
  BLOGGER_OAUTH_SCOPE,
  buildBloggerStateCookieHeader,
  createBloggerOAuthState,
  getBloggerEnv,
  getBloggerRedirectUri,
  isBloggerHttpsRequest,
  readBloggerCookies,
} from '~/lib/.server/blog/bloggerOAuth';

export async function loader({ request, context }: LoaderFunctionArgs) {
  if (request.method !== 'GET') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const env = getBloggerEnv(context?.cloudflare?.env as unknown as Record<string, unknown> | undefined, request);
  const callbackUrl = getBloggerRedirectUri(env.appUrl);

  if (!env.configured) {
    return Response.json(
      {
        configured: false,
        usingCustomCredentials: false,
        callbackUrl,
        error:
          'Google Blogger OAuth credentials are not configured yet. Open "OAuth App Setup" in the Upload to Blogger panel to enter your Google Cloud Client ID & Client Secret, or paste a 1-hour Access Token below.',
      },
      { status: 400 },
    );
  }

  const { configId } = readBloggerCookies(request);
  const { state, nonce } = createBloggerOAuthState(configId);
  const isHttps = isBloggerHttpsRequest(env.appUrl, request);

  const params = new URLSearchParams({
    client_id: env.clientId,
    redirect_uri: callbackUrl,
    response_type: 'code',
    scope: BLOGGER_OAUTH_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });

  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  headers.append('Set-Cookie', buildBloggerStateCookieHeader(nonce, 600, isHttps));

  return new Response(
    JSON.stringify({
      configured: true,
      usingCustomCredentials: env.usingCustomCredentials,
      callbackUrl,
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    }),
    { status: 200, headers },
  );
}
