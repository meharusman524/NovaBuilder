import type { LoaderFunctionArgs } from 'react-router';
import {
  fetchAuthorizedBloggerBlogs,
  getBloggerEnv,
  getBloggerRedirectUri,
  getValidBloggerAccessToken,
  readBloggerCookies,
} from '~/lib/.server/blog/bloggerOAuth';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = getBloggerEnv(context?.cloudflare?.env as unknown as Record<string, unknown> | undefined, request);
  const callbackUrl = getBloggerRedirectUri(env.appUrl);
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

  const valid = await getValidBloggerAccessToken(sessionId, {
    clientId: env.clientId,
    clientSecret: env.clientSecret,
  });

  if (!valid) {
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

  const blogs = await fetchAuthorizedBloggerBlogs(valid.accessToken);

  return Response.json(
    {
      configured: env.configured,
      usingCustomCredentials: env.usingCustomCredentials,
      hasApiKey: Boolean(env.apiKey),
      callbackUrl,
      connected: true,
      hasRefreshToken: Boolean(valid.session.refreshToken),
      expiresAt: valid.session.expiresAt,
      blogs,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
