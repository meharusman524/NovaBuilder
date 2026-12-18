import type { LoaderFunctionArgs } from 'react-router';
import { toApiErrorResponse, ValidationError } from '~/lib/.server/api/errors';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { getBloggerEnv, getValidBloggerAccessToken, readBloggerCookies } from '~/lib/.server/blog/bloggerOAuth';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.blog.blogger-lookup');

export async function loader({ request, context }: LoaderFunctionArgs) {
  try {
    const reqUrl = new URL(request.url);
    const rawBlogUrl = (reqUrl.searchParams.get('url') || '').trim();

    if (!rawBlogUrl) {
      throw new ValidationError('Enter your public Blogger website URL (for example, https://yourblog.blogspot.com).');
    }

    let safeBlogUrl: string;

    try {
      safeBlogUrl = normalizeProviderBaseUrl(rawBlogUrl, { allowLocal: false });
    } catch (error) {
      throw new ValidationError(error instanceof Error ? error.message : 'Enter a valid public https:// Blogger URL.');
    }

    const env = getBloggerEnv(context?.cloudflare?.env as unknown as Record<string, unknown> | undefined);
    const { sessionId } = readBloggerCookies(request);

    const sessionToken = await getValidBloggerAccessToken(sessionId, {
      clientId: env.clientId,
      clientSecret: env.clientSecret,
    });

    const buildLookupRequest = (targetBlogUrl: string) => {
      const parsedTarget = new URL(targetBlogUrl);

      const dashboardMatch = parsedTarget.pathname.match(
        /\/blog\/(?:posts|pages|comments|stats|earnings|layout|themes|settings)\/(\d+)/i,
      );
      const directBlogId =
        dashboardMatch?.[1] || parsedTarget.searchParams.get('blogID') || parsedTarget.searchParams.get('blogId');

      const lookupUrl =
        directBlogId && /^\d{3,64}$/.test(directBlogId.trim())
          ? new URL(`https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(directBlogId.trim())}`)
          : new URL('https://www.googleapis.com/blogger/v3/blogs/byurl');

      if (!(directBlogId && /^\d{3,64}$/.test(directBlogId.trim()))) {
        lookupUrl.searchParams.set('url', targetBlogUrl);
      }

      if (!sessionToken && env.apiKey) {
        lookupUrl.searchParams.set('key', env.apiKey);
      }

      return lookupUrl;
    };

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    if (sessionToken) {
      headers.Authorization = `Bearer ${sessionToken.accessToken}`;
    } else if (!env.apiKey) {
      throw new ValidationError(
        'Connect Google Blogger or configure GOOGLE_BLOGGER_API_KEY in Settings > Secrets to look up a Blog ID by URL.',
      );
    }

    let response = await fetch(buildLookupRequest(safeBlogUrl).toString(), { headers });

    if (response.status === 404) {
      const originUrl = new URL(safeBlogUrl).origin;

      if (originUrl !== safeBlogUrl) {
        response = await fetch(buildLookupRequest(originUrl).toString(), { headers });
      }
    }

    const payload = (await response.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      url?: string;
      description?: string;
      error?: { message?: string };
    };

    if (!response.ok || !payload.id) {
      const errorMessage =
        response.status === 404 || payload.error?.message === 'Requested entity was not found.'
          ? `No Blogger site was found at ${safeBlogUrl}. Enter your public Blogspot URL (for example, https://yourblog.blogspot.com) or paste your numeric Blog ID directly.`
          : payload.error?.message || `Could not find a Blogger site at ${safeBlogUrl}.`;

      return Response.json({ error: errorMessage }, { status: response.status >= 400 ? response.status : 404 });
    }

    return Response.json({
      id: payload.id,
      name: payload.name || 'Blogger Site',
      url: payload.url || safeBlogUrl,
      description: payload.description || '',
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      return toApiErrorResponse(error);
    }

    logger.debug('Blogger URL lookup failed', error instanceof Error ? error.message : 'unknown error');

    return Response.json({ error: 'Could not look up the Blogger site right now.' }, { status: 502 });
  }
}
