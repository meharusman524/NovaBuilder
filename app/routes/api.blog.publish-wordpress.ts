import type { ActionFunctionArgs } from 'react-router';
import { toApiErrorResponse, ValidationError } from '~/lib/.server/api/errors';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.blog.publish-wordpress');

interface WordPressPublishRequestBody {
  siteUrl?: unknown;
  username?: unknown;
  applicationPassword?: unknown;
  status?: unknown;
  title?: unknown;
  slug?: unknown;
  excerpt?: unknown;
  contentHtml?: unknown;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const body = await readJsonBody<WordPressPublishRequestBody>(request, { maxBytes: 512 * 1024 });

    const rawSiteUrl = typeof body.siteUrl === 'string' ? body.siteUrl.trim() : '';
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const applicationPassword = typeof body.applicationPassword === 'string' ? body.applicationPassword.trim() : '';
    const status = body.status === 'publish' ? 'publish' : 'draft';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
    const excerpt = typeof body.excerpt === 'string' ? body.excerpt.trim() : '';
    const contentHtml = typeof body.contentHtml === 'string' ? body.contentHtml : '';

    if (!rawSiteUrl) {
      throw new ValidationError('WordPress Site URL is required (for example, https://yourblog.com).');
    }

    if (!username || !applicationPassword) {
      throw new ValidationError('WordPress username and Application Password are required.');
    }

    if (!title || !contentHtml.trim()) {
      throw new ValidationError('Article title and content are required before publishing.');
    }

    let safeSiteUrl: string;

    try {
      safeSiteUrl = normalizeProviderBaseUrl(rawSiteUrl, { allowLocal: false }).replace(/\/wp-json.*$/i, '');
    } catch (error) {
      throw new ValidationError(
        error instanceof Error ? error.message : 'Enter a valid public https:// WordPress site URL.',
      );
    }

    const endpoint = `${safeSiteUrl}/wp-json/wp/v2/posts`;
    const authHeader = `Basic ${Buffer.from(`${username}:${applicationPassword}`, 'utf8').toString('base64')}`;

    const wpResponse = await fetch(endpoint, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        title,
        slug: slug || undefined,
        excerpt: excerpt || undefined,
        content: contentHtml,
        status,
      }),
    });

    if (wpResponse.status >= 300 && wpResponse.status < 400) {
      return Response.json(
        {
          error:
            'WordPress endpoint returned a redirect. Use the canonical site URL (for example https://www.yoursite.com).',
        },
        { status: 400 },
      );
    }

    const payload = (await wpResponse.json().catch(() => ({}))) as {
      id?: number;
      link?: string;
      status?: string;
      title?: { rendered?: string } | string;
      message?: string;
      code?: string;
    };

    if (!wpResponse.ok) {
      const upstreamHint =
        wpResponse.status === 401 || wpResponse.status === 403
          ? 'WordPress rejected the username or Application Password.'
          : wpResponse.status === 404
            ? 'WordPress REST API (/wp-json/wp/v2/posts) was not found on that URL. Check permalinks or use WordPress XML export.'
            : payload.message || `WordPress returned HTTP ${wpResponse.status}.`;

      return Response.json({ error: upstreamHint }, { status: wpResponse.status >= 400 ? wpResponse.status : 502 });
    }

    return Response.json({
      id: payload.id,
      link: payload.link || safeSiteUrl,
      status: payload.status || status,
      title: typeof payload.title === 'object' && payload.title ? payload.title.rendered || title : title,
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      return toApiErrorResponse(error);
    }

    logger.debug('WordPress publish request failed', error instanceof Error ? error.message : 'unknown error');

    return Response.json(
      { error: 'Could not reach the WordPress site. Verify the URL is online and allows REST API requests.' },
      { status: 502 },
    );
  }
}
