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

function extractBloggerBlogIdOrUrl(raw: string): { blogId: string; blogUrl?: string } {
  const trimmed = raw.trim();

  if (!trimmed) {
    return { blogId: '' };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);

      const dashboardMatch = parsed.pathname.match(
        /\/blog\/(?:posts|pages|comments|stats|earnings|layout|themes|settings)\/(\d+)/i,
      );

      if (dashboardMatch?.[1]) {
        return { blogId: dashboardMatch[1] };
      }

      const queryBlogId = parsed.searchParams.get('blogID') || parsed.searchParams.get('blogId');

      if (queryBlogId && /^\d{3,64}$/.test(queryBlogId.trim())) {
        return { blogId: queryBlogId.trim() };
      }

      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return { blogId: '', blogUrl: parsed.origin };
      }
    } catch {
      // Fall through to standard ID validation
    }
  }

  return { blogId: trimmed };
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const body = await readJsonBody<BloggerPublishRequestBody>(request, { maxBytes: 512 * 1024 });

    const rawBlogInput = typeof body.blogId === 'string' ? body.blogId.trim() : '';
    const extractedBlog = extractBloggerBlogIdOrUrl(rawBlogInput);

    let blogId = extractedBlog.blogId;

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

    if (!extractedBlog.blogUrl && !SAFE_BLOG_ID_RE.test(blogId)) {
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

    if (!accessToken) {
      throw new ValidationError(
        apiKey
          ? 'Creating or updating Blogger posts requires connecting Google Blogger OAuth or pasting an OAuth Access Token (an API Key alone is read-only).'
          : 'Connect Google Blogger via OAuth or enter a Google OAuth Access Token to publish to Blogger.',
      );
    }

    if (!blogId && extractedBlog.blogUrl) {
      const lookupUrl = new URL('https://www.googleapis.com/blogger/v3/blogs/byurl');
      lookupUrl.searchParams.set('url', extractedBlog.blogUrl);

      const lookupHeaders: Record<string, string> = { Accept: 'application/json' };

      if (accessToken) {
        lookupHeaders.Authorization = `Bearer ${accessToken}`;
      } else if (apiKey) {
        lookupUrl.searchParams.set('key', apiKey);
      }

      const lookupResp = await fetch(lookupUrl.toString(), { headers: lookupHeaders });
      const lookupData = (await lookupResp.json().catch(() => ({}))) as { id?: string };

      if (!lookupResp.ok || !lookupData.id || !SAFE_BLOG_ID_RE.test(lookupData.id)) {
        return Response.json(
          {
            error: `Could not find a Blogger site at ${extractedBlog.blogUrl}. Paste your numeric Blog ID from blogger.com/blog/posts/<BLOG_ID>.`,
          },
          { status: lookupResp.status >= 400 ? lookupResp.status : 404 },
        );
      }

      blogId = lookupData.id;
    }

    let isUpdate = Boolean(postId);

    const buildTargetUrl = (updateMode: boolean) => {
      const url = new URL(
        updateMode
          ? `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/${encodeURIComponent(postId)}`
          : `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/?isDraft=${isDraft ? 'true' : 'false'}`,
      );

      if (apiKey && !accessToken) {
        url.searchParams.set('key', apiKey);
      }

      return url;
    };

    const postBody: Record<string, unknown> = {
      kind: 'blogger#post',
      title,
      content: contentHtml,
      labels,
    };

    if (scheduledIso) {
      postBody.published = scheduledIso;
    }

    const sendBloggerPost = (tokenOrKey: string, isKeyAuth: boolean, updateMode = isUpdate) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };

      if (!isKeyAuth) {
        headers.Authorization = `Bearer ${tokenOrKey}`;
      }

      return fetch(buildTargetUrl(updateMode).toString(), {
        method: updateMode ? 'PUT' : 'POST',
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

    if (bloggerResponse.status === 404 && isUpdate) {
      const blogCheckUrl = new URL(`https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}`);

      if (!accessToken && apiKey) {
        blogCheckUrl.searchParams.set('key', apiKey);
      }

      const blogCheckResp = await fetch(blogCheckUrl.toString(), {
        headers: {
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          Accept: 'application/json',
        },
      });

      if (blogCheckResp.ok) {
        isUpdate = false;
        bloggerResponse = await sendBloggerPost(accessToken || apiKey, Boolean(!accessToken && apiKey), false);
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
      let hint: string;

      if (bloggerResponse.status === 401 || bloggerResponse.status === 403) {
        hint =
          !accessToken && apiKey
            ? 'Creating or updating Blogger posts requires a Google OAuth Access Token (an API Key alone is read-only). Connect Google Blogger or paste an OAuth Access Token.'
            : 'Google Blogger API rejected the credentials or blog permissions. Verify your Blog ID, Access Token, or API Key.';
      } else if (bloggerResponse.status === 404) {
        hint =
          !accessToken && apiKey
            ? `Blogger Blog ID "${blogId}" was not found or requires OAuth authorization. Creating posts requires a Google OAuth Access Token; verify your numeric Blog ID and OAuth token.`
            : `Blogger Blog ID "${blogId}"${isUpdate ? ` or Post ID "${postId}"` : ''} was not found (404). Verify your numeric Blog ID from your Blogger dashboard URL (blogger.com/blog/posts/<BLOG_ID>).`;
      } else {
        hint = payload.error?.message || `Blogger API returned HTTP ${bloggerResponse.status}.`;
      }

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
        } else {
          const errData = (await revertResp.json().catch(() => ({}))) as { error?: { message?: string } };

          return Response.json(
            {
              error:
                errData.error?.message ||
                `Post content updated, but reverting it to Draft failed (HTTP ${revertResp.status}).`,
            },
            { status: revertResp.status >= 400 ? revertResp.status : 502 },
          );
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
        } else {
          const errData = (await publishResp.json().catch(() => ({}))) as { error?: { message?: string } };

          return Response.json(
            {
              error:
                errData.error?.message ||
                `Post content updated, but publishing it ${scheduledIso ? 'on schedule' : 'live'} failed (HTTP ${publishResp.status}).`,
            },
            { status: publishResp.status >= 400 ? publishResp.status : 502 },
          );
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
