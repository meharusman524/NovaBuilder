import { describe, expect, it, vi } from 'vitest';
import { createEmptyDraft } from '~/lib/blog/blogDraftStore';
import {
  compileDraftToBloggerAtom,
  compileDraftToExternalPostHtml,
  compileDraftToWordPressWxr,
  toSafeHttpUrl,
} from '~/lib/blog/blogExternalPublish';
import { action as bloggerAction } from '~/routes/api.blog.publish-blogger';
import { action as wordPressAction } from '~/routes/api.blog.publish-wordpress';

describe('WordPress & Blogger external publishing and exports', () => {
  it('generates valid WordPress WXR XML, Blogger Atom XML, and clean HTML with safe URLs', () => {
    const draft = createEmptyDraft({
      title: 'Shipping Fast with <Local> AI',
      slug: 'shipping-fast-local-ai',
      author: 'Usman',
      category: 'Engineering',
      excerpt: 'Build **fast** editorial workflows.',
      coverImage: 'javascript:alert(1)',
      keywords: ['ai', 'wordpress'],
      sections: [
        {
          id: 's1',
          heading: 'Why Speed Matters ]]> Today',
          body: '- **Zero latency**\n- Local control',
          kind: 'standard',
        },
      ],
    });

    expect(toSafeHttpUrl('javascript:alert(1)')).toBe('');
    expect(toSafeHttpUrl('https://picsum.photos/seed/test/1200/630')).toBe('https://picsum.photos/seed/test/1200/630');

    const html = compileDraftToExternalPostHtml(draft);
    expect(html).not.toContain('javascript:alert');
    expect(html).toContain('<h2>Why Speed Matters ]]&gt; Today</h2>');
    expect(html).toContain('<li><strong>Zero latency</strong></li>');

    const wxr = compileDraftToWordPressWxr(draft);
    expect(wxr).toContain('<wp:wxr_version>1.2</wp:wxr_version>');
    expect(wxr).toContain('<wp:post_name><![CDATA[shipping-fast-local-ai]]></wp:post_name>');
    expect(wxr).toContain('category domain="post_tag" nicename="wordpress"');
    expect(wxr).toContain('<![CDATA[Shipping Fast with <Local> AI]]>');

    const atom = compileDraftToBloggerAtom(draft);
    expect(atom).toContain('<feed xmlns="http://www.w3.org/2005/Atom"');
    expect(atom).toContain('term="http://schemas.google.com/blogger/2008/kind#post"');
    expect(atom).toContain('term="Engineering"');
    expect(atom).toContain('term="wordpress"');
    expect(atom).toContain('&lt;h2&gt;Why Speed Matters');
  });

  it('renders safe section images with captions in external HTML exports and strips unsafe URLs', () => {
    const draft = createEmptyDraft({
      title: 'Visual Guide',
      slug: 'visual-guide',
      sections: [
        {
          id: 'img-safe',
          heading: 'Architecture Overview',
          body: 'How components connect together.',
          kind: 'standard',
          imageUrl: 'https://example.com/images/architecture.jpg',
          imageCaption: 'System architecture & data flow',
        },
        {
          id: 'img-unsafe',
          heading: 'Unsafe Section',
          body: 'Should omit bad image URL.',
          kind: 'standard',
          imageUrl: 'javascript:alert(2)',
          imageCaption: 'Should not appear',
        },
      ],
    });

    const html = compileDraftToExternalPostHtml(draft);
    expect(html).toContain('<figure style="margin:18px 0;">');
    expect(html).toContain('src="https://example.com/images/architecture.jpg"');
    expect(html).toContain('>System architecture &amp; data flow</figcaption>');
    expect(html).not.toContain('javascript:alert(2)');
    expect(html).not.toContain('Should not appear');
  });

  it('blocks private/SSRF WordPress URLs and uploads cleanly to valid public WordPress REST API', async () => {
    const blockedReq = new Request('http://localhost:3000/api/blog/publish-wordpress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        siteUrl: 'http://169.254.169.254/latest/meta-data',
        username: 'admin',
        applicationPassword: 'secret',
        status: 'draft',
        title: 'Test Post',
        contentHtml: '<p>Hello</p>',
      }),
    });

    const blockedRes = await wordPressAction({ request: blockedReq } as never);
    expect(blockedRes.status).toBe(400);

    const originalFetch = globalThis.fetch;

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        id: 42,
        link: 'https://exampleblog.com/?p=42',
        status: 'draft',
        title: { rendered: 'Test Post' },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const validReq = new Request('http://localhost:3000/api/blog/publish-wordpress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteUrl: 'https://exampleblog.com/',
          username: 'usman',
          applicationPassword: 'abcd efgh ijkl',
          status: 'draft',
          title: 'Test Post',
          slug: 'test-post',
          contentHtml: '<p>Hello World</p>',
        }),
      });

      const okRes = await wordPressAction({ request: validReq } as never);
      expect(okRes.status).toBe(200);

      const okJson = (await okRes.json()) as { id: number; link: string };
      expect(okJson.id).toBe(42);
      expect(okJson.link).toBe('https://exampleblog.com/?p=42');
      expect(fetchMock).toHaveBeenCalledWith(
        'https://exampleblog.com/wp-json/wp/v2/posts',
        expect.objectContaining({ method: 'POST', redirect: 'manual' }),
      );
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }
  });

  it('validates Blogger blogId and posts cleanly to Blogger API v3', async () => {
    const invalidIdReq = new Request('http://localhost:3000/api/blog/publish-blogger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blogId: '../evil',
        accessToken: 'ya29.token',
        title: 'My Post',
        contentHtml: '<p>Hello</p>',
      }),
    });

    const invalidRes = await bloggerAction({ request: invalidIdReq } as never);
    expect(invalidRes.status).toBe(400);

    const originalFetch = globalThis.fetch;

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        id: '987654',
        url: 'https://myblog.blogspot.com/2026/12/my-post.html',
        status: 'DRAFT',
        title: 'My Post',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const validReq = new Request('http://localhost:3000/api/blog/publish-blogger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blogId: '1234567890',
          accessToken: 'ya29.validtoken',
          isDraft: true,
          title: 'My Post',
          contentHtml: '<p>Hello</p>',
          labels: ['Guides', 'AI'],
        }),
      });

      const okRes = await bloggerAction({ request: validReq } as never);
      expect(okRes.status).toBe(200);

      const okJson = (await okRes.json()) as { id: string; url: string };
      expect(okJson.id).toBe('987654');
      expect(fetchMock).toHaveBeenCalledWith(
        'https://www.googleapis.com/blogger/v3/blogs/1234567890/posts/?isDraft=true',
        expect.objectContaining({ method: 'POST' }),
      );
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }
  });

  it('completes Blogger OAuth popup flow, stores refresh token, auto-refreshes expired token, and supports update/schedule publishing', async () => {
    const { loader: oauthUrlLoader } = await import('~/routes/api.blog.blogger-oauth.url');
    const { loader: oauthCallbackLoader } = await import('~/routes/auth.blogger.callback');
    const { loader: oauthStatusLoader } = await import('~/routes/api.blog.blogger-oauth.status');
    const { action: oauthDisconnectAction } = await import('~/routes/api.blog.blogger-oauth.disconnect');

    const cfEnv = {
      APP_URL: 'https://preview.example.run.app',
      GOOGLE_BLOGGER_CLIENT_ID: 'client-123.apps.googleusercontent.com',
      GOOGLE_BLOGGER_CLIENT_SECRET: 'secret-456',
    };

    const urlRes = await oauthUrlLoader({
      request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/url'),
      context: { cloudflare: { env: cfEnv } },
    } as never);
    expect(urlRes.status).toBe(200);

    const urlJson = (await urlRes.json()) as { configured: boolean; url: string; callbackUrl: string };
    expect(urlJson.configured).toBe(true);
    expect(urlJson.callbackUrl).toBe('https://preview.example.run.app/auth/blogger/callback');
    expect(urlJson.url).toContain('access_type=offline');
    expect(urlJson.url).toContain('prompt=consent');

    const stateCookieHeader = urlRes.headers.get('Set-Cookie') || '';
    const stateNonceMatch = stateCookieHeader.match(/oauth_blogger_state_nonce=([^;]+)/);
    expect(stateNonceMatch?.[1]).toBeTruthy();

    const parsedAuthUrl = new URL(urlJson.url);
    const oauthState = parsedAuthUrl.searchParams.get('state') || '';

    const originalFetch = globalThis.fetch;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);

      if (urlStr === 'https://oauth2.googleapis.com/token') {
        const bodyStr = String(init?.body || '');

        if (bodyStr.includes('grant_type=refresh_token')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              access_token: 'ya29.refreshed_access',
              expires_in: 3600,
            }),
          } as Response;
        }

        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'ya29.initial_access',
            refresh_token: '1//refresh_token_secret',
            expires_in: 3600,
          }),
        } as Response;
      }

      if (urlStr === 'https://www.googleapis.com/blogger/v3/users/self/blogs') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [{ id: '99887766', name: 'My Tech Blog', url: 'https://mytech.blogspot.com/' }],
          }),
        } as Response;
      }

      if (urlStr === 'https://www.googleapis.com/blogger/v3/blogs/99887766/posts/post-555') {
        const authHeader = (init?.headers as Record<string, string>)?.Authorization;

        if (authHeader === 'Bearer ya29.initial_access') {
          return {
            ok: false,
            status: 401,
            json: async () => ({ error: { message: 'Token expired' } }),
          } as Response;
        }

        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'post-555',
            url: 'https://mytech.blogspot.com/2026/12/updated.html',
            status: 'SCHEDULED',
            title: 'Scheduled Post',
          }),
        } as Response;
      }

      throw new Error(`Unexpected fetch URL: ${urlStr}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const cbRes = await oauthCallbackLoader({
        request: new Request(
          `https://preview.example.run.app/auth/blogger/callback?code=auth-code-1&state=${encodeURIComponent(oauthState)}`,
          {
            headers: {
              Cookie: `oauth_blogger_state_nonce=${stateNonceMatch![1]}`,
            },
          },
        ),
        context: { cloudflare: { env: cfEnv } },
      } as never);
      expect(cbRes.status).toBe(200);

      const cbHtml = await cbRes.text();
      expect(cbHtml).toContain('BLOGGER_OAUTH_SUCCESS');

      const setCookies = cbRes.headers.get('Set-Cookie') || '';
      const sessionMatch = setCookies.match(/oauth_blogger_session=([^;]+)/);
      expect(sessionMatch?.[1]).toBeTruthy();

      const sessionCookie = `oauth_blogger_session=${sessionMatch![1]}`;

      const statusRes = await oauthStatusLoader({
        request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/status', {
          headers: { Cookie: sessionCookie },
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);
      const statusJson = (await statusRes.json()) as {
        connected: boolean;
        hasRefreshToken: boolean;
        blogs: Array<{ id: string; name: string }>;
      };
      expect(statusJson.connected).toBe(true);
      expect(statusJson.hasRefreshToken).toBe(true);
      expect(statusJson.blogs[0]?.id).toBe('99887766');

      // Test updating an existing post with scheduling when initial token triggers 401 -> automatic refresh rotation
      const updateRes = await bloggerAction({
        request: new Request('https://preview.example.run.app/api/blog/publish-blogger', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: sessionCookie,
            Origin: 'https://preview.example.run.app',
          },
          body: JSON.stringify({
            blogId: '99887766',
            postId: 'post-555',
            isDraft: false,
            scheduledAt: '2026-12-25T10:00:00.000Z',
            title: 'Scheduled Post',
            contentHtml: '<p>Updated body</p>',
            labels: ['Guides', 'Blogger'],
          }),
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);

      expect(updateRes.status).toBe(200);

      const updateJson = (await updateRes.json()) as { id: string; updatedExisting: boolean; status: string };
      expect(updateJson.id).toBe('post-555');
      expect(updateJson.updatedExisting).toBe(true);

      // CSRF protection: cross-origin disconnect must be rejected with 403
      const badDisconnect = await oauthDisconnectAction({
        request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/disconnect', {
          method: 'POST',
          headers: { Cookie: sessionCookie, Origin: 'https://evil.example.com' },
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);
      expect(badDisconnect.status).toBe(403);

      const goodDisconnect = await oauthDisconnectAction({
        request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/disconnect', {
          method: 'POST',
          headers: { Cookie: sessionCookie, Origin: 'https://preview.example.run.app' },
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);
      expect(goodDisconnect.status).toBe(200);
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }
  });

  it('resolves Blogger Blog ID from public website URL using GOOGLE_BLOGGER_API_KEY and blocks private URLs', async () => {
    const { loader: lookupLoader } = await import('~/routes/api.blog.blogger-lookup');

    const blockedRes = await lookupLoader({
      request: new Request('http://localhost:3000/api/blog/blogger-lookup?url=http://127.0.0.1:8080'),
      context: { cloudflare: { env: { GOOGLE_BLOGGER_API_KEY: 'api-key-test' } } },
    } as never);
    expect(blockedRes.status).toBe(400);

    const originalFetch = globalThis.fetch;

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        id: '44556677',
        name: 'Looked Up Blog',
        url: 'https://lookedup.blogspot.com/',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const okRes = await lookupLoader({
        request: new Request('http://localhost:3000/api/blog/blogger-lookup?url=https://lookedup.blogspot.com'),
        context: { cloudflare: { env: { GOOGLE_BLOGGER_API_KEY: 'api-key-test' } } },
      } as never);
      expect(okRes.status).toBe(200);

      const data = (await okRes.json()) as { id: string; name: string };
      expect(data.id).toBe('44556677');
      expect(data.name).toBe('Looked Up Blog');
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }
  });

  it('extracts Blog ID from Blogger dashboard URL, recovers from deleted postId 404, and explains missing Blog ID 404s', async () => {
    const originalFetch = globalThis.fetch;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);

      if (
        urlStr === 'https://www.googleapis.com/blogger/v3/blogs/1234567890/posts/deleted-post-99' &&
        init?.method === 'PUT'
      ) {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: { message: 'Requested entity was not found.' } }),
        } as Response;
      }

      if (urlStr === 'https://www.googleapis.com/blogger/v3/blogs/1234567890') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: '1234567890', name: 'My Blog' }),
        } as Response;
      }

      if (
        urlStr === 'https://www.googleapis.com/blogger/v3/blogs/1234567890/posts/?isDraft=true' &&
        init?.method === 'POST'
      ) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'new-post-100',
            url: 'https://myblog.blogspot.com/2026/12/new-post.html',
            status: 'DRAFT',
            title: 'Recovered Post',
          }),
        } as Response;
      }

      return {
        ok: false,
        status: 404,
        json: async () => ({ error: { message: 'Requested entity was not found.' } }),
      } as Response;
    });

    vi.stubGlobal('fetch', fetchMock);

    try {
      const recoverReq = new Request('http://localhost:3000/api/blog/publish-blogger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blogId: 'https://www.blogger.com/blog/posts/1234567890',
          postId: 'deleted-post-99',
          accessToken: 'ya29.validtoken',
          isDraft: true,
          title: 'Recovered Post',
          contentHtml: '<p>Recovered</p>',
        }),
      });

      const recoverRes = await bloggerAction({ request: recoverReq } as never);
      expect(recoverRes.status).toBe(200);

      const recoverJson = (await recoverRes.json()) as { id: string; updatedExisting: boolean };
      expect(recoverJson.id).toBe('new-post-100');
      expect(recoverJson.updatedExisting).toBe(false);

      const missingBlogReq = new Request('http://localhost:3000/api/blog/publish-blogger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blogId: '999999999999',
          accessToken: 'ya29.validtoken',
          isDraft: true,
          title: 'Missing Blog Post',
          contentHtml: '<p>Body</p>',
        }),
      });

      const missingRes = await bloggerAction({ request: missingBlogReq } as never);
      expect(missingRes.status).toBe(404);

      const missingJson = (await missingRes.json()) as { error: string };
      expect(missingJson.error).toContain('999999999999');
      expect(missingJson.error).not.toBe('Requested entity was not found.');
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }
  });

  it('stores custom Blogger OAuth credentials via HttpOnly config cookie, enforces Origin CSRF, never leaks secrets, and clears cleanly', async () => {
    const { action: configAction } = await import('~/routes/api.blog.blogger-oauth.config');
    const { loader: oauthUrlLoader } = await import('~/routes/api.blog.blogger-oauth.url');
    const { loader: oauthStatusLoader } = await import('~/routes/api.blog.blogger-oauth.status');
    const { action: lookupAction } = await import('~/routes/api.blog.blogger-lookup');

    const cfEnv = {
      APP_URL: 'https://preview.example.run.app',
    };

    // Unconfigured without env or config cookie should return 400 with OAuth App Setup guidance (not nonexistent Settings > Secrets)
    const unconfiguredRes = await oauthUrlLoader({
      request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/url'),
      context: { cloudflare: { env: cfEnv } },
    } as never);
    expect(unconfiguredRes.status).toBe(400);

    const unconfiguredJson = (await unconfiguredRes.json()) as { error: string; configured: boolean };
    expect(unconfiguredJson.configured).toBe(false);
    expect(unconfiguredJson.error).toContain('OAuth App Setup');
    expect(unconfiguredJson.error).not.toContain('Settings > Secrets');

    // Cross-origin POST must be rejected with 403
    const badOriginRes = await configAction({
      request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example.com' },
        body: JSON.stringify({
          clientId: 'custom-client.apps.googleusercontent.com',
          clientSecret: 'GOCSPX-super-secret',
        }),
      }),
      context: { cloudflare: { env: cfEnv } },
    } as never);
    expect(badOriginRes.status).toBe(403);

    // Same-origin POST stores config server-side and returns HttpOnly SameSite=None cookie without leaking clientSecret
    const saveRes = await configAction({
      request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://preview.example.run.app' },
        body: JSON.stringify({
          clientId: 'custom-client.apps.googleusercontent.com',
          clientSecret: 'GOCSPX-super-secret',
          apiKey: 'AIzaCustomLookupKey',
        }),
      }),
      context: { cloudflare: { env: cfEnv } },
    } as never);
    expect(saveRes.status).toBe(200);

    const saveText = await saveRes.text();
    expect(saveText).not.toContain('GOCSPX-super-secret');
    expect(saveText).not.toContain('AIzaCustomLookupKey');

    const saveJson = JSON.parse(saveText) as {
      ok: boolean;
      configured: boolean;
      usingCustomCredentials: boolean;
      hasApiKey: boolean;
      callbackUrl: string;
    };
    expect(saveJson.ok).toBe(true);
    expect(saveJson.configured).toBe(true);
    expect(saveJson.usingCustomCredentials).toBe(true);
    expect(saveJson.hasApiKey).toBe(true);
    expect(saveJson.callbackUrl).toBe('https://preview.example.run.app/auth/blogger/callback');

    const cfgSetCookie = saveRes.headers.get('Set-Cookie') || '';
    const cfgMatch = cfgSetCookie.match(/oauth_blogger_cfg=([^;]+)/);
    expect(cfgMatch?.[1]).toBeTruthy();
    expect(cfgSetCookie).toContain('HttpOnly');
    expect(cfgSetCookie).toContain('SameSite=None');
    expect(cfgSetCookie).toContain('Secure');

    const cfgCookie = `oauth_blogger_cfg=${cfgMatch![1]}`;

    // Status and URL endpoints now see configured: true with the custom clientId
    const statusRes = await oauthStatusLoader({
      request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/status', {
        headers: { Cookie: cfgCookie },
      }),
      context: { cloudflare: { env: cfEnv } },
    } as never);
    const statusJson = (await statusRes.json()) as {
      configured: boolean;
      usingCustomCredentials: boolean;
      hasApiKey: boolean;
    };
    expect(statusJson.configured).toBe(true);
    expect(statusJson.usingCustomCredentials).toBe(true);
    expect(statusJson.hasApiKey).toBe(true);

    const urlRes = await oauthUrlLoader({
      request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/url', {
        headers: { Cookie: cfgCookie },
      }),
      context: { cloudflare: { env: cfEnv } },
    } as never);
    expect(urlRes.status).toBe(200);

    const urlJson = (await urlRes.json()) as { url: string };
    expect(urlJson.url).toContain('client_id=custom-client.apps.googleusercontent.com');

    // POST /api/blog/blogger-lookup also accepts inline apiKey in JSON body
    const originalFetch = globalThis.fetch;

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: '55667788', name: 'POST Lookup Blog', url: 'https://postlookup.blogspot.com/' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const lookupRes = await lookupAction({
        request: new Request('https://preview.example.run.app/api/blog/blogger-lookup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: 'https://postlookup.blogspot.com', apiKey: 'AIzaInlineKey' }),
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);
      expect(lookupRes.status).toBe(200);

      const lookupData = (await lookupRes.json()) as { id: string };
      expect(lookupData.id).toBe('55667788');
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }

    // DELETE clears saved credentials
    const clearRes = await configAction({
      request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/config', {
        method: 'DELETE',
        headers: { Cookie: cfgCookie, Origin: 'https://preview.example.run.app' },
      }),
      context: { cloudflare: { env: cfEnv } },
    } as never);
    expect(clearRes.status).toBe(200);

    const clearJson = (await clearRes.json()) as { configured: boolean; usingCustomCredentials: boolean };
    expect(clearJson.configured).toBe(false);
    expect(clearJson.usingCustomCredentials).toBe(false);
  });

  it('infers live HTTPS/HTTP request origin when APP_URL is unset, uses SameSite=Lax on HTTP, persists credentials across restarts, and publishes with OAuth even when an API Key is also provided', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');

    const { action: configAction } = await import('~/routes/api.blog.blogger-oauth.config');
    const { loader: oauthUrlLoader } = await import('~/routes/api.blog.blogger-oauth.url');
    const { loader: oauthCallbackLoader } = await import('~/routes/auth.blogger.callback');
    const { loader: oauthStatusLoader } = await import('~/routes/api.blog.blogger-oauth.status');
    const { resetBloggerOAuthCacheForTests } = await import('~/lib/.server/blog/bloggerOAuth');

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novabuilder-blogger-oauth-'));
    const storePath = path.join(tempDir, 'blogger-oauth.json');
    const prevStoreEnv = process.env.NOVABUILDER_BLOGGER_OAUTH_STORE;
    const prevAppUrl = process.env.APP_URL;
    const prevPublicAppUrl = process.env.VITE_PUBLIC_APP_URL;
    const originalFetch = globalThis.fetch;

    process.env.NOVABUILDER_BLOGGER_OAUTH_STORE = storePath;
    delete process.env.APP_URL;
    delete process.env.VITE_PUBLIC_APP_URL;
    resetBloggerOAuthCacheForTests();

    try {
      // 1. Live HTTPS preview origin inferred automatically from request when APP_URL is unset
      const liveSaveRes = await configAction({
        request: new Request('https://ais-live.example.run.app/api/blog/blogger-oauth/config', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://ais-live.example.run.app',
            'X-Forwarded-Proto': 'https',
            'X-Forwarded-Host': 'ais-live.example.run.app',
          },
          body: JSON.stringify({
            clientId: 'live-client.apps.googleusercontent.com',
            clientSecret: 'GOCSPX-live-secret',
          }),
        }),
        context: { cloudflare: { env: {} } },
      } as never);
      expect(liveSaveRes.status).toBe(200);

      const liveSaveJson = (await liveSaveRes.json()) as { callbackUrl: string };
      expect(liveSaveJson.callbackUrl).toBe('https://ais-live.example.run.app/auth/blogger/callback');

      // 2. Local HTTP emits SameSite=Lax without Secure so localhost / Electron stores cookies properly
      const httpSaveRes = await configAction({
        request: new Request('http://localhost:3000/api/blog/blogger-oauth/config', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'http://localhost:3000',
            Host: 'localhost:3000',
          },
          body: JSON.stringify({
            clientId: 'local-client.apps.googleusercontent.com',
            clientSecret: 'GOCSPX-local-secret',
          }),
        }),
        context: { cloudflare: { env: {} } },
      } as never);
      expect(httpSaveRes.status).toBe(200);

      const httpCookieHeader = httpSaveRes.headers.get('Set-Cookie') || '';
      const cfgMatch = httpCookieHeader.match(/oauth_blogger_cfg=([^;]+)/);
      expect(cfgMatch?.[1]).toBeTruthy();
      expect(httpCookieHeader).toContain('HttpOnly');
      expect(httpCookieHeader).toContain('SameSite=Lax');
      expect(httpCookieHeader).not.toContain('; Secure');

      const cfgCookie = `oauth_blogger_cfg=${cfgMatch![1]}`;

      // Complete OAuth callback to store a session
      const urlRes = await oauthUrlLoader({
        request: new Request('http://localhost:3000/api/blog/blogger-oauth/url', {
          headers: { Cookie: cfgCookie, Host: 'localhost:3000' },
        }),
        context: { cloudflare: { env: {} } },
      } as never);

      const urlJson = (await urlRes.json()) as { url: string };
      const oauthState = new URL(urlJson.url).searchParams.get('state') || '';
      const stateNonceMatch = (urlRes.headers.get('Set-Cookie') || '').match(/oauth_blogger_state_nonce=([^;]+)/);

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(input);

        if (urlStr === 'https://oauth2.googleapis.com/token') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              access_token: 'ya29.persisted_access',
              refresh_token: '1//persisted_refresh',
              expires_in: 3600,
            }),
          } as Response;
        }

        if (urlStr === 'https://www.googleapis.com/blogger/v3/users/self/blogs') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [{ id: '777888999', name: 'Persisted Blog', url: 'https://persisted.blogspot.com/' }],
            }),
          } as Response;
        }

        if (urlStr === 'https://www.googleapis.com/blogger/v3/blogs/777888999/posts/?isDraft=true') {
          const authHeader = (init?.headers as Record<string, string>)?.Authorization;
          expect(authHeader).toBe('Bearer ya29.persisted_access');

          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: 'post-oauth-plus-apikey',
              url: 'https://persisted.blogspot.com/2026/12/test.html',
              status: 'DRAFT',
            }),
          } as Response;
        }

        throw new Error(`Unexpected fetch URL: ${urlStr}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      const cbRes = await oauthCallbackLoader({
        request: new Request(
          `http://localhost:3000/auth/blogger/callback?code=code-persist&state=${encodeURIComponent(oauthState)}`,
          {
            headers: {
              Host: 'localhost:3000',
              Cookie: `${cfgCookie}; oauth_blogger_state_nonce=${stateNonceMatch![1]}`,
            },
          },
        ),
        context: { cloudflare: { env: {} } },
      } as never);
      expect(cbRes.status).toBe(200);

      const sessionMatch = (cbRes.headers.get('Set-Cookie') || '').match(/oauth_blogger_session=([^;]+)/);
      const sessionCookie = `oauth_blogger_session=${sessionMatch![1]}`;

      // 3. Simulate server restart by clearing in-memory Maps and verifying disk rehydration
      resetBloggerOAuthCacheForTests();
      expect(fs.existsSync(storePath)).toBe(true);

      const statusAfterRestart = await oauthStatusLoader({
        request: new Request('http://localhost:3000/api/blog/blogger-oauth/status', {
          headers: { Host: 'localhost:3000', Cookie: `${cfgCookie}; ${sessionCookie}` },
        }),
        context: { cloudflare: { env: {} } },
      } as never);
      const statusJson = (await statusAfterRestart.json()) as {
        configured: boolean;
        connected: boolean;
        hasRefreshToken: boolean;
        blogs: Array<{ id: string }>;
      };
      expect(statusJson.configured).toBe(true);
      expect(statusJson.connected).toBe(true);
      expect(statusJson.hasRefreshToken).toBe(true);
      expect(statusJson.blogs[0]?.id).toBe('777888999');

      // 4. Publishing still sends Bearer OAuth token even when an apiKey is also present in the request
      const publishRes = await bloggerAction({
        request: new Request('http://localhost:3000/api/blog/publish-blogger', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Host: 'localhost:3000',
            Origin: 'http://localhost:3000',
            Cookie: `${cfgCookie}; ${sessionCookie}`,
          },
          body: JSON.stringify({
            blogId: '777888999',
            apiKey: 'AIzaReadOnlyKeyPresentToo',
            isDraft: true,
            title: 'OAuth With API Key Coexistence',
            contentHtml: '<p>Published cleanly</p>',
          }),
        }),
        context: { cloudflare: { env: {} } },
      } as never);
      expect(publishRes.status).toBe(200);
    } finally {
      vi.stubGlobal('fetch', originalFetch);
      resetBloggerOAuthCacheForTests();

      if (prevStoreEnv === undefined) {
        delete process.env.NOVABUILDER_BLOGGER_OAUTH_STORE;
      } else {
        process.env.NOVABUILDER_BLOGGER_OAUTH_STORE = prevStoreEnv;
      }

      if (prevAppUrl === undefined) {
        delete process.env.APP_URL;
      } else {
        process.env.APP_URL = prevAppUrl;
      }

      if (prevPublicAppUrl === undefined) {
        delete process.env.VITE_PUBLIC_APP_URL;
      } else {
        process.env.VITE_PUBLIC_APP_URL = prevPublicAppUrl;
      }

      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('prevents cross-source OAuth credential mixing, clears expired session cookies, surfaces blogsError, fails fast on API-key-only publish, surfaces update status errors, and enforces Origin on cookie-authenticated stats/lookup', async () => {
    const { getBloggerEnv, resetBloggerOAuthCacheForTests, saveBloggerCustomConfig, saveBloggerSession } =
      await import('~/lib/.server/blog/bloggerOAuth');

    const { loader: oauthStatusLoader } = await import('~/routes/api.blog.blogger-oauth.status');
    const { action: statsAction } = await import('~/routes/api.blog.blogger-stats');
    const { action: lookupAction } = await import('~/routes/api.blog.blogger-lookup');

    resetBloggerOAuthCacheForTests();

    const originalFetch = globalThis.fetch;

    try {
      // 1. Atomic credential pairing: partial env clientId must NOT mix with customConfig clientSecret
      saveBloggerCustomConfig('cfg-atomic', {
        clientId: 'custom-id.apps.googleusercontent.com',
        clientSecret: 'custom-secret',
      });

      const env = getBloggerEnv(
        {
          APP_URL: 'https://preview.example.run.app',
          GOOGLE_BLOGGER_CLIENT_ID: 'orphan-env-id.apps.googleusercontent.com',
        },
        new Request('https://preview.example.run.app/api/blog/blogger-oauth/status', {
          headers: { Cookie: 'oauth_blogger_cfg=cfg-atomic' },
        }),
      );
      expect(env.clientId).toBe('custom-id.apps.googleusercontent.com');
      expect(env.clientSecret).toBe('custom-secret');
      expect(env.usingCustomCredentials).toBe(true);

      // 2. Expired/invalid session cookie is cleared on /api/blog/blogger-oauth/status
      const expiredSessionRes = await oauthStatusLoader({
        request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/status', {
          headers: { Cookie: 'oauth_blogger_session=dead-session-id' },
        }),
        context: { cloudflare: { env: { APP_URL: 'https://preview.example.run.app' } } },
      } as never);
      expect(expiredSessionRes.status).toBe(200);
      expect(expiredSessionRes.headers.get('Set-Cookie') || '').toContain('Max-Age=0');

      const expiredJson = (await expiredSessionRes.json()) as { connected: boolean };
      expect(expiredJson.connected).toBe(false);

      // 3. Valid session with Google 403 on blog list surfaces blogsError instead of empty misleading list
      const validSessionId = 'live-session-403';
      saveBloggerSession(validSessionId, {
        accessToken: 'ya29.valid_token',
        expiresInSec: 3600,
      });

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const urlStr = String(input);

        if (urlStr === 'https://www.googleapis.com/blogger/v3/users/self/blogs') {
          return {
            ok: false,
            status: 403,
            json: async () => ({
              error: { message: 'Blogger API has not been used in project before or it is disabled.' },
            }),
          } as Response;
        }

        if (urlStr === 'https://www.googleapis.com/blogger/v3/blogs/1234567890/posts/existing-1') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: 'existing-1',
              url: 'https://myblog.blogspot.com/2026/12/post.html',
              status: 'DRAFT',
            }),
          } as Response;
        }

        if (urlStr === 'https://www.googleapis.com/blogger/v3/blogs/1234567890/posts/existing-1/publish') {
          return {
            ok: false,
            status: 403,
            json: async () => ({ error: { message: 'Publish permission denied.' } }),
          } as Response;
        }

        return { ok: false, status: 500, json: async () => ({}) } as Response;
      });
      vi.stubGlobal('fetch', fetchMock);

      const cfEnv = { APP_URL: 'https://preview.example.run.app' };

      const status403Res = await oauthStatusLoader({
        request: new Request('https://preview.example.run.app/api/blog/blogger-oauth/status', {
          headers: { Cookie: `oauth_blogger_session=${validSessionId}` },
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);

      const status403Json = (await status403Res.json()) as { connected: boolean; blogsError?: string };
      expect(status403Json.connected).toBe(true);
      expect(status403Json.blogsError).toContain('disabled');

      // 4. API key alone fails fast on publish-blogger with 400 (read-only key cannot publish)
      const callsBeforeApiKeyOnly = fetchMock.mock.calls.length;

      const apiKeyOnlyRes = await bloggerAction({
        request: new Request('https://preview.example.run.app/api/blog/publish-blogger', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            blogId: '1234567890',
            apiKey: 'AIzaReadOnlyOnly',
            title: 'Should Fail Fast',
            contentHtml: '<p>Hi</p>',
          }),
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);
      expect(apiKeyOnlyRes.status).toBe(400);
      expect(fetchMock.mock.calls.length).toBe(callsBeforeApiKeyOnly);

      // 5. Updating an existing draft to Live surfaces /publish failure instead of silently returning DRAFT
      const failedPublishStepRes = await bloggerAction({
        request: new Request('https://preview.example.run.app/api/blog/publish-blogger', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            blogId: '1234567890',
            postId: 'existing-1',
            accessToken: 'ya29.valid_token',
            isDraft: false,
            title: 'Should Fail Publish Transition',
            contentHtml: '<p>Updated</p>',
          }),
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);
      expect(failedPublishStepRes.status).toBe(403);

      const failedPublishStepJson = (await failedPublishStepRes.json()) as { error: string };
      expect(failedPublishStepJson.error).toContain('Publish permission denied');

      // 6. Strict Origin CSRF check rejects missing Origin header on cookie-authenticated stats and lookup POST
      const statsNoOriginRes = await statsAction({
        request: new Request('https://preview.example.run.app/api/blog/blogger-stats', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `oauth_blogger_session=${validSessionId}`,
          },
          body: JSON.stringify({ blogId: '1234567890' }),
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);
      expect(statsNoOriginRes.status).toBe(403);

      const lookupNoOriginRes = await lookupAction({
        request: new Request('https://preview.example.run.app/api/blog/blogger-lookup', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `oauth_blogger_session=${validSessionId}`,
          },
          body: JSON.stringify({ url: 'https://myblog.blogspot.com' }),
        }),
        context: { cloudflare: { env: cfEnv } },
      } as never);
      expect(lookupNoOriginRes.status).toBe(403);
    } finally {
      vi.stubGlobal('fetch', originalFetch);
      resetBloggerOAuthCacheForTests();
    }
  });
});
