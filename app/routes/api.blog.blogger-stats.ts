import type { ActionFunctionArgs } from 'react-router';
import { toApiErrorResponse, ValidationError } from '~/lib/.server/api/errors';
import { readJsonBody } from '~/lib/.server/api/read-body';
import {
  getBloggerEnv,
  getValidBloggerAccessToken,
  isAllowedBloggerOrigin,
  readBloggerCookies,
} from '~/lib/.server/blog/bloggerOAuth';
import type { BloggerSyncedBlogStats, BloggerSyncedPostSummary } from '~/types/blog';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.blog.blogger-stats');

interface BloggerStatsRequestBody {
  blogId?: unknown;
  accessToken?: unknown;
  apiKey?: unknown;
}

const SAFE_BLOG_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;

function extractBloggerBlogId(raw: string): string {
  const trimmed = raw.trim();

  if (!trimmed) {
    return '';
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);

      const dashboardMatch = parsed.pathname.match(
        /\/blog\/(?:posts|pages|comments|stats|earnings|layout|themes|settings)\/(\d+)/i,
      );

      if (dashboardMatch?.[1]) {
        return dashboardMatch[1];
      }

      const queryBlogId = parsed.searchParams.get('blogID') || parsed.searchParams.get('blogId');

      if (queryBlogId && SAFE_BLOG_ID_RE.test(queryBlogId.trim())) {
        return queryBlogId.trim();
      }
    } catch {
      return '';
    }
  }

  return trimmed;
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const body = await readJsonBody<BloggerStatsRequestBody>(request, { maxBytes: 32 * 1024 });
    const rawBlogId = typeof body.blogId === 'string' ? body.blogId.trim() : '';
    const blogId = extractBloggerBlogId(rawBlogId);
    const manualAccessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
    const manualApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';

    if (!SAFE_BLOG_ID_RE.test(blogId)) {
      throw new ValidationError('Enter a valid Blogger Blog ID before syncing Blogger stats.');
    }

    const env = getBloggerEnv(context?.cloudflare?.env as unknown as Record<string, unknown> | undefined, request);
    const { sessionId } = readBloggerCookies(request);

    let accessToken = manualAccessToken;

    const apiKey = manualApiKey || env.apiKey;

    let usingSessionCookie = false;

    if (!accessToken && sessionId) {
      const originHeader = request.headers.get('Origin');

      if (!isAllowedBloggerOrigin(originHeader, env.appUrl)) {
        return Response.json({ error: 'Forbidden origin' }, { status: 403 });
      }

      const validSession = await getValidBloggerAccessToken(sessionId, {
        clientId: env.clientId,
        clientSecret: env.clientSecret,
      });

      if (validSession) {
        accessToken = validSession.accessToken;
        usingSessionCookie = true;
      }
    }

    if (!accessToken && !apiKey) {
      throw new ValidationError(
        'Connect Google Blogger, enter an OAuth Access Token, or provide a Blogger API Key to sync stats.',
      );
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    const authParams = new URLSearchParams();

    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    } else if (apiKey) {
      authParams.set('key', apiKey);
    }

    const blogUrl = new URL(`https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}`);
    authParams.forEach((value, key) => blogUrl.searchParams.set(key, value));

    const postsUrl = new URL(`https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts`);
    postsUrl.searchParams.set('fetchBodies', 'false');
    postsUrl.searchParams.set('maxResults', '50');
    authParams.forEach((value, key) => postsUrl.searchParams.set(key, value));

    let [blogRes, postsRes] = await Promise.all([
      fetch(blogUrl.toString(), { headers }),
      fetch(postsUrl.toString(), { headers }),
    ]);

    if ((blogRes.status === 401 || postsRes.status === 401) && usingSessionCookie && sessionId) {
      const refreshed = await getValidBloggerAccessToken(
        sessionId,
        {
          clientId: env.clientId,
          clientSecret: env.clientSecret,
        },
        true,
      );

      if (refreshed) {
        headers.Authorization = `Bearer ${refreshed.accessToken}`;
        [blogRes, postsRes] = await Promise.all([
          fetch(blogUrl.toString(), { headers }),
          fetch(postsUrl.toString(), { headers }),
        ]);
      }
    }

    const blogPayload = (await blogRes.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      url?: string;
      updated?: string;
      posts?: { totalItems?: number };
      pages?: { totalItems?: number };
      error?: { message?: string };
    };

    if (!blogRes.ok || !blogPayload.id) {
      const errorMsg =
        blogPayload.error?.message || `Could not load Blogger stats for Blog ID ${blogId} (HTTP ${blogRes.status}).`;

      return Response.json({ error: errorMsg }, { status: blogRes.status >= 400 ? blogRes.status : 502 });
    }

    const postsPayload = (await postsRes.json().catch(() => ({}))) as {
      items?: Array<{
        id?: string;
        title?: string;
        url?: string;
        status?: string;
        published?: string;
        updated?: string;
        labels?: string[];
        replies?: { totalItems?: string | number };
      }>;
    };

    const posts: BloggerSyncedPostSummary[] = postsRes.ok
      ? (postsPayload.items || [])
          .filter((item): item is NonNullable<typeof item> & { id: string } => Boolean(item?.id))
          .map((item) => {
            const rawComments = item.replies?.totalItems;

            const commentCount =
              typeof rawComments === 'number'
                ? rawComments
                : typeof rawComments === 'string'
                  ? Number.parseInt(rawComments, 10) || 0
                  : 0;

            return {
              id: item.id,
              title: item.title || 'Untitled Post',
              url: item.url || '',
              status: item.status || 'LIVE',
              published: item.published,
              updated: item.updated,
              labels: Array.isArray(item.labels) ? item.labels.filter((l): l is string => typeof l === 'string') : [],
              commentCount: Math.max(0, commentCount),
            };
          })
      : [];

    const result: BloggerSyncedBlogStats = {
      blog: {
        id: blogPayload.id,
        name: blogPayload.name || `Blog ${blogPayload.id}`,
        url: blogPayload.url || '',
        totalPosts: typeof blogPayload.posts?.totalItems === 'number' ? blogPayload.posts.totalItems : posts.length,
        totalPages: typeof blogPayload.pages?.totalItems === 'number' ? blogPayload.pages.totalItems : 0,
        updated: blogPayload.updated,
      },
      posts,
      syncedAt: new Date().toISOString(),
    };

    return Response.json(result);
  } catch (error) {
    if (error instanceof ValidationError) {
      return toApiErrorResponse(error);
    }

    logger.debug('Blogger stats sync failed', error instanceof Error ? error.message : 'unknown error');

    return Response.json({ error: 'Could not sync Blogger stats right now.' }, { status: 502 });
  }
}
