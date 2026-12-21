import type { ActionFunctionArgs } from 'react-router';
import {
  buildBloggerSessionCookieHeader,
  deleteBloggerSession,
  getBloggerEnv,
  isAllowedBloggerOrigin,
  readBloggerCookies,
} from '~/lib/.server/blog/bloggerOAuth';

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const env = getBloggerEnv(context?.cloudflare?.env as unknown as Record<string, unknown> | undefined, request);
  const originHeader = request.headers.get('Origin');

  if (!isAllowedBloggerOrigin(originHeader, env.appUrl)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 });
  }

  const { sessionId } = readBloggerCookies(request);
  deleteBloggerSession(sessionId);

  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  headers.append('Set-Cookie', buildBloggerSessionCookieHeader('', 0));

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}
