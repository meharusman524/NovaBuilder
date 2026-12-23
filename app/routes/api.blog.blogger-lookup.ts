import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { toApiErrorResponse, ValidationError } from '~/lib/.server/api/errors';
import { normalizeProviderBaseUrl } from '~/lib/.server/api/provider-url';
import { readJsonBody } from '~/lib/.server/api/read-body';
import {
  getBloggerEnv,
  getValidBloggerAccessToken,
  isAllowedBloggerOrigin,
  readBloggerCookies,
} from '~/lib/.server/blog/bloggerOAuth';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.blog.blogger-lookup');

interface BloggerLookupBody {
  url?: unknown;
  apiKey?: unknown;
  accessToken?: unknown;
}

async function performBloggerLookup(params: {
  request: Request;
  cloudflareEnv?: Record<string, unknown>;
  rawBlogUrl: string;
  manualApiKey?: string;
  manualAccessToken?: string;
}) {
  const { request, cloudflareEnv, rawBlogUrl, manualApiKey = '', manualAccessToken = '' } = params;

  if (!rawBlogUrl) {
    throw new ValidationError('Enter your public Blogger website URL (for example, https://yourblog.blogspot.com).');
  }

  let safeBlogUrl: string;

  try {
    safeBlogUrl = normalizeProviderBaseUrl(rawBlogUrl, { allowLocal: false });
  } catch (error) {
    throw new ValidationError(error instanceof Error ? error.message : 'Enter a valid public https:// Blogger URL.');
  }

  const env = getBloggerEnv(cloudflareEnv, request);
  const { sessionId } = readBloggerCookies(request);
  const effectiveApiKey = manualApiKey.trim() || env.apiKey;

  if (!manualAccessToken.trim() && sessionId && request.method === 'POST') {
    const originHeader = request.headers.get('Origin');

    if (!isAllowedBloggerOrigin(originHeader, env.appUrl)) {
      return Response.json({ error: 'Forbidden origin' }, { status: 403 });
    }
  }

  let sessionToken = manualAccessToken.trim()
    ? null
    : await getValidBloggerAccessToken(sessionId, {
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

    if (!manualAccessToken.trim() && !sessionToken && effectiveApiKey) {
      lookupUrl.searchParams.set('key', effectiveApiKey);
    }

    return lookupUrl;
  };

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (manualAccessToken.trim()) {
    headers.Authorization = `Bearer ${manualAccessToken.trim()}`;
  } else if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken.accessToken}`;
  } else if (!effectiveApiKey) {
    throw new ValidationError(
      'Connect Google Blogger OAuth or paste a Google Blogger API Key (or OAuth Access Token) in the Upload to Blogger panel to look up a Blog ID by URL.',
    );
  }

  let response = await fetch(buildLookupRequest(safeBlogUrl).toString(), { headers });

  if (response.status === 401 && !manualAccessToken.trim() && sessionToken && sessionId) {
    const refreshed = await getValidBloggerAccessToken(
      sessionId,
      {
        clientId: env.clientId,
        clientSecret: env.clientSecret,
      },
      true,
    );

    if (refreshed) {
      sessionToken = refreshed;
      headers.Authorization = `Bearer ${refreshed.accessToken}`;
      response = await fetch(buildLookupRequest(safeBlogUrl).toString(), { headers });
    }
  }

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
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  try {
    const reqUrl = new URL(request.url);
    const rawBlogUrl = (reqUrl.searchParams.get('url') || '').trim();

    return await performBloggerLookup({
      request,
      cloudflareEnv: context?.cloudflare?.env as unknown as Record<string, unknown> | undefined,
      rawBlogUrl,
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      return toApiErrorResponse(error);
    }

    logger.debug('Blogger URL lookup failed', error instanceof Error ? error.message : 'unknown error');

    return Response.json({ error: 'Could not look up the Blogger site right now.' }, { status: 502 });
  }
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const body = await readJsonBody<BloggerLookupBody>(request, { maxBytes: 16 * 1024 });
    const rawBlogUrl = typeof body.url === 'string' ? body.url.trim() : '';
    const manualApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const manualAccessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';

    return await performBloggerLookup({
      request,
      cloudflareEnv: context?.cloudflare?.env as unknown as Record<string, unknown> | undefined,
      rawBlogUrl,
      manualApiKey,
      manualAccessToken,
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      return toApiErrorResponse(error);
    }

    logger.debug('Blogger POST URL lookup failed', error instanceof Error ? error.message : 'unknown error');

    return Response.json({ error: 'Could not look up the Blogger site right now.' }, { status: 502 });
  }
}
