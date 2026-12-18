import { describe, expect, it, vi } from 'vitest';
import { parseAiJsonResponse } from '~/lib/blog/blogAiService';
import {
  compileDraftToHtml,
  compileDraftToMarkdown,
  computeArticleMetrics,
  createEmptyDraft,
  getDefaultCoverImage,
  sanitizeCoverImageUrl,
  slugifyTitle,
  upsertBlogDraft,
} from '~/lib/blog/blogDraftStore';
import {
  buildBlogPostRecord,
  buildEditorialBlogSiteFiles,
  extractBase64ImageAsset,
  injectBlogRouteIntoAppTsx,
  insertDraftIntoActiveBlogProject,
  inspectWorkspaceBlogStatus,
  parseBlogPostsFromModule,
  renderBlogPostsModule,
  toWorkspaceFilePath,
  upsertPostIntoList,
} from '~/lib/blog/blogSiteBridge';
import type { FileMap } from '~/lib/stores/files';
import { workbenchStore } from '~/lib/stores/workbench';

describe('Blog Studio domain helpers & parsing', () => {
  it('slugifies titles cleanly and generates deterministic picsum cover URLs', () => {
    expect(slugifyTitle("Why Local-First AI Wins in '26!")).toBe('why-local-first-ai-wins-in-26');
    expect(slugifyTitle('   ')).toBe('untitled-article');
    expect(getDefaultCoverImage('my post slug')).toBe('https://picsum.photos/seed/my-post-slug/1200/630');
  });

  it('computes accurate metrics and compiles frontmatter Markdown & HTML', () => {
    const draft = createEmptyDraft({
      title: 'Local-First React Apps',
      slug: 'local-first-react-apps',
      author: 'Usman',
      category: 'Engineering',
      language: 'Hinglish',
      metaTitle: 'Local-First React Guide',
      metaDescription: 'Build ultra-fast local-first React apps with zero latency.',
      excerpt: 'A guide to instant local-first React apps.',
      keywords: ['react', 'local-first'],
      sections: [
        {
          id: 's1',
          heading: 'Why Speed Matters',
          body: 'Local-first React apps keep state instant and resilient offline.',
          kind: 'standard',
        },
      ],
    });

    const metrics = computeArticleMetrics(draft);
    expect(metrics.headingCount).toBe(1);
    expect(metrics.wordCount).toBeGreaterThan(15);
    expect(metrics.keywordMatches).toBe(2);
    expect(metrics.metaTitleLength).toBe('Local-First React Guide'.length);

    const md = compileDraftToMarkdown(draft);
    expect(md).toContain('language: "Hinglish"');
    expect(md).toContain('author: "Usman"');
    expect(md).toContain('## Why Speed Matters');

    const html = compileDraftToHtml(draft);
    expect(html).toContain('referrerpolicy="no-referrer"');
    expect(html).toContain('<h1>Local-First React Apps</h1>');
  });

  it('strips local model control tokens, <think> blocks, and markdown code fences before parsing JSON', () => {
    const messyLocalModelOutput = `<channel|>thought
<think>Let me organize the JSON structure carefully...</think>
Here is your article JSON:
\`\`\`json
{
  "title": "Shipping Fast with Ollama",
  "slug": "shipping-fast-with-ollama",
  "keywords": ["ollama", "local llm",],
  "sections": [
    { "heading": "Why Local Models", "body": "Zero API latency.", }
  ]
}
\`\`\`
<|im_end|>`;

    const parsed = parseAiJsonResponse<{
      title: string;
      slug: string;
      keywords: string[];
      sections: Array<{ heading: string; body: string }>;
    }>(messyLocalModelOutput);

    expect(parsed.title).toBe('Shipping Fast with Ollama');
    expect(parsed.keywords).toEqual(['ollama', 'local llm']);
    expect(parsed.sections).toHaveLength(1);
  });

  it('detects workspace blog status across schemas and auto-increments colliding slugs instead of overwriting distinct drafts', () => {
    expect(inspectWorkspaceBlogStatus({})).toBe('empty');

    const nonBlogFiles: FileMap = {
      [toWorkspaceFilePath('src/App.tsx')]: {
        type: 'file',
        isBinary: false,
        content: 'export default function App() { return <div>Dashboard</div>; }',
      },
    };
    expect(inspectWorkspaceBlogStatus(nonBlogFiles)).toBe('non-blog-project');

    const blogFiles: FileMap = {
      [toWorkspaceFilePath('src/data/blogPosts.ts')]: {
        type: 'file',
        isBinary: false,
        content: renderBlogPostsModule([]),
      },
    };
    expect(inspectWorkspaceBlogStatus(blogFiles)).toBe('blog-project');

    expect(
      inspectWorkspaceBlogStatus({
        [toWorkspaceFilePath('src/data/posts.ts')]: {
          type: 'file',
          isBinary: false,
          content: 'export const posts = [];',
        },
      }),
    ).toBe('blog-project');
    expect(
      inspectWorkspaceBlogStatus({
        [toWorkspaceFilePath('blog.json')]: { type: 'file', isBinary: false, content: '[]' },
      }),
    ).toBe('blog-project');
    expect(
      inspectWorkspaceBlogStatus({
        [toWorkspaceFilePath('content/hello-world.mdx')]: { type: 'file', isBinary: false, content: '# Hello' },
      }),
    ).toBe('blog-project');

    const draft = createEmptyDraft({
      id: 'd1',
      title: 'Edge Caching Guide',
      slug: 'edge-caching-guide',
      excerpt: 'Original summary.',
    });

    const post1 = buildBlogPostRecord(draft);
    const moduleCode = renderBlogPostsModule([post1]);
    const parsedPosts = parseBlogPostsFromModule(moduleCode);
    expect(parsedPosts).toHaveLength(1);

    // Updating title/slug while tracking previousSlug replaces in place instead of duplicating
    const updatedDraft = {
      ...draft,
      title: 'Edge Caching Deep Dive',
      slug: 'edge-caching-deep-dive',
      excerpt: 'Updated summary.',
    };

    const post2 = buildBlogPostRecord(updatedDraft);
    const { posts, replaced } = upsertPostIntoList(parsedPosts, post2, 'edge-caching-guide');
    expect(replaced).toBe(true);
    expect(posts).toHaveLength(1);
    expect(posts[0].slug).toBe('edge-caching-deep-dive');
    expect(posts[0].excerpt).toBe('Updated summary.');

    // Distinct draft with colliding slug gets auto-incremented (-2, -3) instead of overwriting
    const distinctDraft = createEmptyDraft({
      id: 'd2',
      title: 'Edge Caching Deep Dive',
      slug: 'edge-caching-deep-dive',
      excerpt: 'Second independent article.',
    });

    const post3 = buildBlogPostRecord(distinctDraft);
    const collidedResult = upsertPostIntoList(posts, post3);
    expect(collidedResult.replaced).toBe(false);
    expect(collidedResult.posts).toHaveLength(2);
    expect(collidedResult.resolvedSlug).toBe('edge-caching-deep-dive-2');

    const starterFiles = buildEditorialBlogSiteFiles(posts, 'The Monograph');
    expect(starterFiles.some((f) => f.path === 'src/data/blogPosts.ts')).toBe(true);
    expect(starterFiles.some((f) => f.path === 'public/blog.html')).toBe(true);
  });

  it('safely injects /blog route into standard App.tsx and skips unsupported custom App structures', () => {
    const standardApp = `export default function App() {\n  return <main>Calculator</main>;\n}\n`;
    const injected = injectBlogRouteIntoAppTsx(standardApp);
    expect(injected.injected).toBe(true);
    expect(injected.content).toContain('_NovaOriginalApp');
    expect(injected.content).toContain('href="/blog"');
    expect(injected.content).toContain('BlogCatalogView');

    const customApp = `export { CustomShell as default } from './shell';\n`;
    const skipped = injectBlogRouteIntoAppTsx(customApp);
    expect(skipped.injected).toBe(false);
    expect(skipped.content).toBe(customApp);
  });

  it('decodes base64 cover uploads and saves them to public/images/<slug>.<ext> when inserting into a project', async () => {
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    const asset = extractBase64ImageAsset(tinyPngDataUrl, 'binary cover test');
    expect(asset).not.toBeNull();
    expect(asset?.relativePath).toBe('public/images/binary-cover-test.png');
    expect(asset?.publicUrl).toBe('/images/binary-cover-test.png');
    expect(asset?.bytes.byteLength).toBeGreaterThan(10);

    workbenchStore.files.set({
      [toWorkspaceFilePath('src/data/blogPosts.ts')]: {
        type: 'file',
        isBinary: false,
        content: renderBlogPostsModule([]),
      },
    });

    const createFileSpy = vi.spyOn(workbenchStore, 'createFile').mockResolvedValue(true);
    const saveFileSpy = vi.spyOn(workbenchStore, 'saveFileContent').mockResolvedValue(true);

    try {
      const result = await insertDraftIntoActiveBlogProject(
        createEmptyDraft({
          id: 'bin-cover-1',
          title: 'Binary Cover Test',
          slug: 'binary-cover-test',
          coverImage: tinyPngDataUrl,
        }),
      );

      expect(result.slug).toBe('binary-cover-test');
      expect(createFileSpy).toHaveBeenCalledWith(
        toWorkspaceFilePath('public/images/binary-cover-test.png'),
        expect.any(Uint8Array),
      );
      expect(saveFileSpy).toHaveBeenCalledWith(
        toWorkspaceFilePath('src/data/blogPosts.ts'),
        expect.stringContaining('/images/binary-cover-test.png'),
      );
      expect(saveFileSpy).not.toHaveBeenCalledWith(
        toWorkspaceFilePath('src/data/blogPosts.ts'),
        expect.stringContaining('data:image/png;base64,'),
      );
    } finally {
      createFileSpy.mockRestore();
      saveFileSpy.mockRestore();
      workbenchStore.files.set({});
    }
  });

  it('generates outline first and writes sections sequentially, isolating single-section failures for retry', async () => {
    const { generateFullBlogArticle } = await import('~/lib/blog/blogAiService');
    const { providersStore } = await import('~/lib/stores/settings');

    const prevProviders = providersStore.get();
    providersStore.set({
      ...prevProviders,
      Ollama: {
        name: 'Ollama',
        settings: { enabled: true, baseUrl: 'http://127.0.0.1:11434' },
      } as never,
    });

    let callCount = 0;

    const progressMessages: string[] = [];

    const fetchMock = vi.fn().mockImplementation(async () => {
      callCount += 1;

      if (callCount === 1) {
        return {
          ok: true,
          json: async () => ({
            text: JSON.stringify({
              title: 'Chunked Local Guide',
              slug: 'chunked-local-guide',
              metaTitle: 'Chunked Local Guide',
              metaDescription: 'A step-by-step guide to reliable local generation on 6GB VRAM.',
              excerpt: 'Reliable outline-first generation.',
              keywords: ['ollama', 'chunking'],
              sections: [
                { heading: 'Section One', body: 'Outline one' },
                { heading: 'Section Two', body: 'Outline two' },
              ],
            }),
          }),
        };
      }

      if (callCount === 2) {
        return {
          ok: true,
          json: async () => ({
            text: JSON.stringify({ heading: 'Section One', body: 'First completed body.' }),
          }),
        };
      }

      return {
        ok: false,
        status: 504,
        json: async () => ({ error: true, message: 'Ollama request timed out' }),
      };
    });

    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await generateFullBlogArticle(createEmptyDraft({ topic: 'Chunked Local Generation' }), undefined, {
        providerName: 'Ollama',
        modelName: 'qwen3.5:4b',
        onProgress: (p) => progressMessages.push(p.message),
      });

      expect(callCount).toBe(3);
      expect(progressMessages).toContain('Writing section 1 of 2...');
      expect(progressMessages).toContain('Writing section 2 of 2...');
      expect(result.sections).toHaveLength(2);
      expect(result.sections?.[0]?.body).toBe('First completed body.');
      expect(result.sections?.[0]?.generationError).toBeUndefined();
      expect(result.sections?.[1]?.generationError).toContain('Ollama request timed out');
    } finally {
      vi.stubGlobal('fetch', originalFetch);
      providersStore.set(prevProviders);
    }
  });

  it('preflights missing credentials without calling /api/llmcall and reads server error message cleanly', async () => {
    const { generateFullBlogArticle } = await import('~/lib/blog/blogAiService');
    const { providersStore } = await import('~/lib/stores/settings');

    const baseDraft = createEmptyDraft({
      topic: 'Zero-Latency Edge Caching',
    });

    const originalFetch = globalThis.fetch;

    try {
      // 1. When provider has no cookie/env key, preflight stops before /api/llmcall
      const fetchMockNoKey = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ isSet: false }),
      });
      vi.stubGlobal('fetch', fetchMockNoKey);

      await expect(
        generateFullBlogArticle(baseDraft, undefined, {
          providerName: 'OpenAI',
          modelName: 'gpt-4o',
        }),
      ).rejects.toThrow(/No API key or active local endpoint is configured for OpenAI/i);

      expect(fetchMockNoKey).toHaveBeenCalledTimes(1);
      expect(fetchMockNoKey.mock.calls[0]?.[0]).toContain('/api/check-env-key?provider=OpenAI');

      // 2. When local Ollama provider is enabled, calls /api/llmcall and parses ApiErrorBody.message on failure
      const prevProviders = providersStore.get();
      providersStore.set({
        ...prevProviders,
        Ollama: {
          name: 'Ollama',
          settings: { enabled: true, baseUrl: 'http://127.0.0.1:11434' },
        } as never,
      });

      const fetchMockLlmError = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({
          error: true,
          message: 'Invalid or missing API key',
          statusCode: 401,
          isRetryable: false,
          provider: 'Ollama',
        }),
      });
      vi.stubGlobal('fetch', fetchMockLlmError);

      await expect(
        generateFullBlogArticle(baseDraft, undefined, {
          providerName: 'Ollama',
          modelName: 'qwen3.5:4b',
        }),
      ).rejects.toThrow('Invalid or missing API key');

      expect(fetchMockLlmError).toHaveBeenCalledWith('/api/llmcall', expect.objectContaining({ method: 'POST' }));

      providersStore.set(prevProviders);
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }
  });

  it('allows clearing/changing custom coverImage URLs and sanitizes unsafe schemes', () => {
    const draft = createEmptyDraft({
      id: 'cover-test-draft',
      title: 'Custom Cover Test',
      slug: 'custom-cover-test',
    });

    const cleared = upsertBlogDraft({
      ...draft,
      coverImage: '',
    });
    expect(cleared.coverImage).toBe('');

    const customUrl = upsertBlogDraft({
      ...cleared,
      coverImage: 'https://cdn.example.com/banners/hero.webp',
    });
    expect(customUrl.coverImage).toBe('https://cdn.example.com/banners/hero.webp');
    expect(buildBlogPostRecord(customUrl).coverImage).toBe('https://cdn.example.com/banners/hero.webp');

    const dataCover = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
    expect(sanitizeCoverImageUrl(dataCover)).toBe(dataCover);
    expect(sanitizeCoverImageUrl('/assets/local-banner.png')).toBe('/assets/local-banner.png');
    expect(sanitizeCoverImageUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeCoverImageUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBe('');
  });
});
