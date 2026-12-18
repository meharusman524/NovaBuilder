import type { LoaderFunctionArgs } from 'react-router';
import {
  BLOGGER_OAUTH_SCOPE,
  buildBloggerStateCookieHeader,
  createBloggerOAuthState,
  getBloggerEnv,
  getBloggerRedirectUri,
} from '~/lib/.server/blog/bloggerOAuth';

export async function loader({ request, context }: LoaderFunctionArgs) {
  if (request.method !== 'GET') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const env = getBloggerEnv(context?.cloudflare?.env as unknown as Record<string, unknown> | undefined);
  const callbackUrl = getBloggerRedirectUri(env.appUrl);

  if (!env.configured) {
    return Response.json(
      {
        configured: false,
        callbackUrl,
        error:
          'Google Blogger OAuth credentials (GOOGLE_BLOGGER_CLIENT_ID and GOOGLE_BLOGGER_CLIENT_SECRET) are not configured in Settings > Secrets yet.',
      },
      { status: 400 },
    );
  }

  const { state, nonce } = createBloggerOAuthState();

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
  headers.append('Set-Cookie', buildBloggerStateCookieHeader(nonce, 600));

  return new Response(
    JSON.stringify({
      configured: true,
      callbackUrl,
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    }),
    { status: 200, headers },
  );
}
