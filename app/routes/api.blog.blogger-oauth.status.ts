import type { LoaderFunctionArgs } from 'react-router';
import {
  buildBloggerSessionCookieHeader,
  deleteBloggerSession,
  fetchAuthorizedBloggerBlogsWithStatus,
  getBloggerEnv,
  getBloggerRedirectUri,
  getValidBloggerAccessToken,
  isBloggerHttpsRequest,
  readBloggerCookies,
} from '~/lib/.server/blog/bloggerOAuth';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = getBloggerEnv(context?.cloudflare?.env as unknown as Record<string, unknown> | undefined, request);
  const callbackUrl = getBloggerRedirectUri(env.appUrl);
  const isHttps = isBloggerHttpsRequest(env.appUrl, request);
  const { sessionId } = readBloggerCookies(request);

  if (!sessionId) {
    return Response.json(
      {
        configured: env.configured,
        usingCustomCredentials: env.usingCustomCredentials,
        hasApiKey: Boolean(env.apiKey),
        callbackUrl,
        connected: false,
        hasRefreshToken: false,
        blogs: [],
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let valid = await getValidBloggerAccessToken(sessionId, {
    clientId: env.clientId,
    clientSecret: env.clientSecret,
  });

  if (!valid) {
    deleteBloggerSession(sessionId);

    const headers = new Headers({
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', buildBloggerSessionCookieHeader('', 0, isHttps));

    return new Response(
      JSON.stringify({
        configured: env.configured,
        usingCustomCredentials: env.usingCustomCredentials,
        hasApiKey: Boolean(env.apiKey),
        callbackUrl,
        connected: false,
        hasRefreshToken: false,
        blogs: [],
        sessionExpired: true,
      }),
      { status: 200, headers },
    );
  }

  let blogsResult = await fetchAuthorizedBloggerBlogsWithStatus(valid.accessToken);

  if (!blogsResult.ok && blogsResult.status === 401 && valid.session.refreshToken) {
    const refreshed = await getValidBloggerAccessToken(
      sessionId,
      {
        clientId: env.clientId,
        clientSecret: env.clientSecret,
      },
      true,
    );

    if (refreshed) {
      valid = refreshed;
      blogsResult = await fetchAuthorizedBloggerBlogsWithStatus(valid.accessToken);
    }
  }

  if (!blogsResult.ok && blogsResult.status === 401) {
    deleteBloggerSession(sessionId);

    const headers = new Headers({
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', buildBloggerSessionCookieHeader('', 0, isHttps));

    return new Response(
      JSON.stringify({
        configured: env.configured,
        usingCustomCredentials: env.usingCustomCredentials,
        hasApiKey: Boolean(env.apiKey),
        callbackUrl,
        connected: false,
        hasRefreshToken: false,
        blogs: [],
        sessionExpired: true,
      }),
      { status: 200, headers },
    );
  }

  return Response.json(
    {
      configured: env.configured,
      usingCustomCredentials: env.usingCustomCredentials,
      hasApiKey: Boolean(env.apiKey),
      callbackUrl,
      connected: true,
      hasRefreshToken: Boolean(valid.session.refreshToken),
      expiresAt: valid.session.expiresAt,
      blogs: blogsResult.blogs,
      ...(blogsResult.ok ? {} : { blogsError: blogsResult.errorMessage || 'Could not load Blogger sites.' }),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
