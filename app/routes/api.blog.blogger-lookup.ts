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

    const env = getBloggerEnv(context?.cloudflare?.env as Record<string, unknown> | undefined);
    const { sessionId } = readBloggerCookies(request);

    const sessionToken = await getValidBloggerAccessToken(sessionId, {
      clientId: env.clientId,
      clientSecret: env.clientSecret,
    });

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    const lookupUrl = new URL('https://www.googleapis.com/blogger/v3/blogs/byurl');
    lookupUrl.searchParams.set('url', safeBlogUrl);

    if (sessionToken) {
      headers.Authorization = `Bearer ${sessionToken.accessToken}`;
    } else if (env.apiKey) {
      lookupUrl.searchParams.set('key', env.apiKey);
    } else {
      throw new ValidationError(
        'Connect Google Blogger or configure GOOGLE_BLOGGER_API_KEY in Settings > Secrets to look up a Blog ID by URL.',
      );
    }

    const response = await fetch(lookupUrl.toString(), { headers });

    const payload = (await response.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      url?: string;
      description?: string;
      error?: { message?: string };
    };

    if (!response.ok || !payload.id) {
      return Response.json(
        { error: payload.error?.message || `Could not find a Blogger site at ${safeBlogUrl}.` },
        { status: response.status >= 400 ? response.status : 404 },
      );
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
