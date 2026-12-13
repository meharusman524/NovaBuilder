import type { ActionFunctionArgs } from 'react-router';
import { toApiErrorResponse, ValidationError } from '~/lib/.server/api/errors';
import { readJsonBody } from '~/lib/.server/api/read-body';
import {
  getBloggerEnv,
  getValidBloggerAccessToken,
  isAllowedBloggerOrigin,
  readBloggerCookies,
} from '~/lib/.server/blog/bloggerOAuth';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.blog.publish-blogger');

interface BloggerPublishRequestBody {
  blogId?: unknown;
  postId?: unknown;
  accessToken?: unknown;
  apiKey?: unknown;
  isDraft?: unknown;
  scheduledAt?: unknown;
  title?: unknown;
  contentHtml?: unknown;
  labels?: unknown;
}

const SAFE_BLOG_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;
const SAFE_POST_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const body = await readJsonBody<BloggerPublishRequestBody>(request, { maxBytes: 512 * 1024 });

    const blogId = typeof body.blogId === 'string' ? body.blogId.trim() : '';
    const postId = typeof body.postId === 'string' ? body.postId.trim() : '';
    const manualAccessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
    const manualApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const isDraft = body.isDraft !== false;
    const rawScheduledAt = typeof body.scheduledAt === 'string' ? body.scheduledAt.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const contentHtml = typeof body.contentHtml === 'string' ? body.contentHtml : '';

    const labels = Array.isArray(body.labels)
      ? body.labels
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
          .slice(0, 20)
      : [];

    if (!SAFE_BLOG_ID_RE.test(blogId)) {
      throw new ValidationError('Enter a valid Blogger Blog ID (the numeric ID shown in your Blogger dashboard URL).');
    }

    if (postId && !SAFE_POST_ID_RE.test(postId)) {
      throw new ValidationError('Invalid Blogger Post ID for update.');
    }

    let scheduledIso: string | undefined;

    if (!isDraft && rawScheduledAt) {
      const parsedDate = new Date(rawScheduledAt);

      if (Number.isNaN(parsedDate.getTime())) {
        throw new ValidationError('Enter a valid publish date and time for scheduling.');
      }

      scheduledIso = parsedDate.toISOString();
    }

    if (!title || !contentHtml.trim()) {
      throw new ValidationError('Article title and content are required before publishing.');
    }

    const env = getBloggerEnv(context?.cloudflare?.env as Record<string, unknown> | undefined);
    const { sessionId } = readBloggerCookies(request);

    let accessToken = manualAccessToken;

    const apiKey = manualApiKey || env.apiKey;

    let usingSessionCookie = false;

    if (!accessToken && !apiKey && sessionId) {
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
        'Provide a Google OAuth Access Token, Google API Key, or connect via Google OAuth to publish to Blogger.',
      );
    }

    const isUpdate = Boolean(postId);

    const targetUrl = new URL(
      isUpdate
        ? `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/${encodeURIComponent(postId)}`
        : `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/?isDraft=${isDraft ? 'true' : 'false'}`,
    );

    if (apiKey && !accessToken) {
      targetUrl.searchParams.set('key', apiKey);
    }

    const postBody: Record<string, unknown> = {
      kind: 'blogger#post',
      title,
      content: contentHtml,
      labels,
    };

    if (scheduledIso) {
      postBody.published = scheduledIso;
    }

    const sendBloggerPost = (tokenOrKey: string, isKeyAuth: boolean) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };

      if (!isKeyAuth) {
        headers.Authorization = `Bearer ${tokenOrKey}`;
      }

      return fetch(targetUrl.toString(), {
        method: isUpdate ? 'PUT' : 'POST',
        headers,
        body: JSON.stringify(postBody),
      });
    };

    let bloggerResponse = await sendBloggerPost(accessToken || apiKey, Boolean(!accessToken && apiKey));

    if (bloggerResponse.status === 401 && usingSessionCookie && sessionId) {
      const refreshed = await getValidBloggerAccessToken(
        sessionId,
        {
          clientId: env.clientId,
          clientSecret: env.clientSecret,
        },
        true,
      );

      if (refreshed) {
        accessToken = refreshed.accessToken;
        bloggerResponse = await sendBloggerPost(accessToken, false);
      }
    }

    const payload = (await bloggerResponse.json().catch(() => ({}))) as {
      id?: string;
      url?: string;
      status?: string;
      title?: string;
      error?: { message?: string };
    };

    if (!bloggerResponse.ok) {
      const hint =
        bloggerResponse.status === 401 || bloggerResponse.status === 403
          ? 'Google Blogger API rejected the credentials or blog permissions. Verify your Blog ID, Access Token, or API Key.'
          : payload.error?.message || `Blogger API returned HTTP ${bloggerResponse.status}.`;

      return Response.json({ error: hint }, { status: bloggerResponse.status >= 400 ? bloggerResponse.status : 502 });
    }

    let resolvedStatus = payload.status || (isDraft ? 'DRAFT' : scheduledIso ? 'SCHEDULED' : 'LIVE');
    let resolvedUrl = payload.url || `https://www.blogger.com/blog/posts/${encodeURIComponent(blogId)}`;

    if (isUpdate && payload.id) {
      const currentStatus = (payload.status || '').toUpperCase();
      const authHeader = accessToken ? `Bearer ${accessToken}` : undefined;
      const apiParam = !accessToken && apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';

      if (isDraft && currentStatus === 'LIVE') {
        const revertResp = await fetch(
          `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/${encodeURIComponent(payload.id)}/revert${apiParam}`,
          {
            method: 'POST',
            headers: {
              ...(authHeader ? { Authorization: authHeader } : {}),
              Accept: 'application/json',
            },
          },
        );

        if (revertResp.ok) {
          const reverted = (await revertResp.json().catch(() => ({}))) as { status?: string; url?: string };
          resolvedStatus = reverted.status || 'DRAFT';
          resolvedUrl = reverted.url || resolvedUrl;
        }
      } else if (!isDraft && currentStatus === 'DRAFT') {
        const publishUrl = new URL(
          `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/${encodeURIComponent(payload.id)}/publish`,
        );

        if (scheduledIso) {
          publishUrl.searchParams.set('publishDate', scheduledIso);
        }

        if (!accessToken && apiKey) {
          publishUrl.searchParams.set('key', apiKey);
        }

        const publishResp = await fetch(publishUrl.toString(), {
          method: 'POST',
          headers: {
            ...(authHeader ? { Authorization: authHeader } : {}),
            Accept: 'application/json',
          },
        });

        if (publishResp.ok) {
          const publishedData = (await publishResp.json().catch(() => ({}))) as { status?: string; url?: string };
          resolvedStatus = publishedData.status || (scheduledIso ? 'SCHEDULED' : 'LIVE');
          resolvedUrl = publishedData.url || resolvedUrl;
        }
      }
    }

    return Response.json({
      id: payload.id,
      url: resolvedUrl,
      status: resolvedStatus,
      title: payload.title || title,
      updatedExisting: isUpdate,
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      return toApiErrorResponse(error);
    }

    logger.debug('Blogger publish request failed', error instanceof Error ? error.message : 'unknown error');

    return Response.json(
      { error: 'Could not reach Google Blogger API. Verify connectivity or use Blogger XML import.' },
      { status: 502 },
    );
  }
}
