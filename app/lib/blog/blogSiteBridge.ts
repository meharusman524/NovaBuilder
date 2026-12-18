import type { UIMessage } from 'ai';
import {
  compileDraftToMarkdown,
  computeArticleMetrics,
  getDefaultCoverImage,
  sanitizeCoverImageUrl,
  slugifyTitle,
} from '~/lib/blog/blogDraftStore';
import { db, openDatabase } from '~/lib/persistence';
import { createChatFromMessages, getMessagesByUrlIdRaw, setSnapshot } from '~/lib/persistence/db';
import { createMessage } from '~/lib/persistence/messageMigration';
import type { FileMap } from '~/lib/stores/files';
import { workbenchStore } from '~/lib/stores/workbench';
import type { BlogArticleDraft } from '~/types/blog';
import { WORK_DIR } from '~/utils/constants';
import { createCommandActionsString, detectProjectCommands } from '~/utils/projectCommands';

export interface BlogSitePostRecord {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  author: string;
  readTime: string;
  publishedAt: string;
  coverImage: string;
  metaTitle: string;
  metaDescription: string;
  language: string;
  keywords: string[];
  sections: Array<{
    id: string;
    heading: string;
    body: string;
    kind?: string;
  }>;
}

export type WorkspaceBlogStatus = 'empty' | 'blog-project' | 'non-blog-project';

export type WorkspaceBlogSchema = 'blogPostsTs' | 'postsTs' | 'blogJson' | 'contentMdx' | 'appMarker';

export interface WorkspaceBlogTarget {
  schema: WorkspaceBlogSchema;
  targetPath: string;
}

const POSTS_DATA_RELATIVE_PATH = 'src/data/blogPosts.ts';
const POSTS_START_MARKER = '/* NOVABUILDER_BLOG_POSTS_START */';
const POSTS_END_MARKER = '/* NOVABUILDER_BLOG_POSTS_END */';
const BLOG_ROUTE_MARKER = '/* NOVABUILDER_BLOG_ROUTE */';

const POSTS_TS_CANDIDATES = ['src/data/posts.ts', 'data/posts.ts', 'src/lib/posts.ts'];
const BLOG_JSON_CANDIDATES = ['blog.json', 'src/data/blog.json', 'public/blog.json', 'data/blog.json'];

export function toWorkspaceFilePath(relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, '');
  return `${WORK_DIR}/${clean}`;
}

export function extractBase64ImageAsset(
  coverImage: string,
  slug: string,
): {
  relativePath: string;
  publicUrl: string;
  bytes: Uint8Array;
  base64: string;
} | null {
  const match = coverImage.trim().match(/^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,([A-Za-z0-9+/=\s]+)$/i);

  if (!match) {
    return null;
  }

  const rawFormat = match[1].toLowerCase();
  const ext = rawFormat === 'jpeg' ? 'jpg' : rawFormat;
  const cleanBase64 = match[2].replace(/\s+/g, '');

  if (typeof atob !== 'function') {
    return null;
  }

  try {
    const binaryString = atob(cleanBase64);
    const bytes = new Uint8Array(binaryString.length);

    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    const safeSlug = slugifyTitle(slug || 'cover');
    const relativePath = `public/images/${safeSlug}.${ext}`;

    return {
      relativePath,
      publicUrl: `/images/${safeSlug}.${ext}`,
      bytes,
      base64: cleanBase64,
    };
  } catch {
    return null;
  }
}

async function saveBinaryCoverIfBase64(coverImage: string, resolvedSlug: string): Promise<string | undefined> {
  const asset = extractBase64ImageAsset(coverImage, resolvedSlug);

  if (!asset) {
    return undefined;
  }

  try {
    await workbenchStore.createFile(toWorkspaceFilePath(asset.relativePath), asset.bytes);
    return asset.publicUrl;
  } catch {
    // Fallback if binary filesystem write fails (e.g., WebContainer not booted in an isolated mock)
    return undefined;
  }
}

export function buildBlogPostRecord(draft: BlogArticleDraft): BlogSitePostRecord {
  const metrics = computeArticleMetrics(draft);
  const slug = slugifyTitle(draft.slug || draft.title);
  const coverImage = sanitizeCoverImageUrl(draft.coverImage) || getDefaultCoverImage(slug);

  return {
    id: draft.id,
    slug,
    title: draft.title.trim() || 'Untitled Blog Article',
    excerpt: draft.excerpt.trim() || draft.metaDescription.trim() || 'Published from NovaBuilder Blog Studio.',
    category: draft.category.trim() || 'Guides',
    author: draft.author.trim() || 'NovaBuilder Editorial',
    readTime: `${Math.max(1, metrics.readingMinutes)} min read`,
    publishedAt: new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    coverImage,
    metaTitle: (draft.metaTitle || draft.title).trim().slice(0, 60),
    metaDescription: (draft.metaDescription || draft.excerpt).trim().slice(0, 165),
    language: draft.language || 'English',
    keywords: draft.keywords || [],
    sections: draft.sections.map((section) => ({
      id: section.id,
      heading: section.heading,
      body: section.body,
      kind: section.kind || 'standard',
    })),
  };
}

export function parseBlogPostsFromModule(content: string): BlogSitePostRecord[] {
  const startIdx = content.indexOf(POSTS_START_MARKER);
  const endIdx = content.indexOf(POSTS_END_MARKER);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const rawJson = content.slice(startIdx + POSTS_START_MARKER.length, endIdx).trim();

    try {
      const parsed = JSON.parse(rawJson);
      return Array.isArray(parsed) ? (parsed as BlogSitePostRecord[]) : [];
    } catch {
      return [];
    }
  }

  // Fallback parser for custom `posts.ts` files containing a literal JSON array assignment
  const arrayAssignMatch = content.match(/=\s*(\[[\s\S]*\])\s*;?\s*$/);

  if (arrayAssignMatch?.[1]) {
    try {
      const parsed = JSON.parse(arrayAssignMatch[1]);
      return Array.isArray(parsed) ? (parsed as BlogSitePostRecord[]) : [];
    } catch {
      return [];
    }
  }

  return [];
}

export function renderBlogPostsModule(posts: BlogSitePostRecord[]): string {
  return `export interface BlogSectionRecord {
  id: string;
  heading: string;
  body: string;
  kind?: string;
}

export interface BlogPostRecord {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  author: string;
  readTime: string;
  publishedAt: string;
  coverImage: string;
  metaTitle: string;
  metaDescription: string;
  language?: string;
  keywords: string[];
  sections: BlogSectionRecord[];
}

export const BLOG_POSTS: BlogPostRecord[] = ${POSTS_START_MARKER}
${JSON.stringify(posts, null, 2)}
${POSTS_END_MARKER};
`;
}

export function makeUniqueSlug(desiredSlug: string, usedSlugs: Set<string>): string {
  const baseSlug = slugifyTitle(desiredSlug || 'untitled-article');

  if (!usedSlugs.has(baseSlug)) {
    return baseSlug;
  }

  let suffix = 2;

  while (usedSlugs.has(`${baseSlug}-${suffix}`)) {
    suffix += 1;
  }

  return `${baseSlug}-${suffix}`;
}

export function upsertPostIntoList(
  existingPosts: BlogSitePostRecord[],
  incoming: BlogSitePostRecord,
  previousSlug?: string,
): { posts: BlogSitePostRecord[]; replaced: boolean; resolvedSlug: string } {
  const matchIndex = existingPosts.findIndex(
    (post) =>
      (Boolean(incoming.id) && post.id === incoming.id) || (Boolean(previousSlug) && post.slug === previousSlug),
  );

  const otherUsedSlugs = new Set(existingPosts.filter((_, index) => index !== matchIndex).map((post) => post.slug));

  const resolvedSlug = makeUniqueSlug(incoming.slug || incoming.title, otherUsedSlugs);

  const nextRecord: BlogSitePostRecord = {
    ...incoming,
    slug: resolvedSlug,
  };

  if (matchIndex >= 0) {
    const updated = [...existingPosts];
    updated[matchIndex] = nextRecord;

    return { posts: updated, replaced: true, resolvedSlug };
  }

  return { posts: [nextRecord, ...existingPosts], replaced: false, resolvedSlug };
}

export function detectWorkspaceBlogTarget(files: FileMap): WorkspaceBlogTarget | null {
  const blogDataPath = toWorkspaceFilePath(POSTS_DATA_RELATIVE_PATH);

  if (files[blogDataPath]?.type === 'file') {
    return { schema: 'blogPostsTs', targetPath: POSTS_DATA_RELATIVE_PATH };
  }

  for (const candidate of POSTS_TS_CANDIDATES) {
    if (files[toWorkspaceFilePath(candidate)]?.type === 'file') {
      return { schema: 'postsTs', targetPath: candidate };
    }
  }

  for (const candidate of BLOG_JSON_CANDIDATES) {
    if (files[toWorkspaceFilePath(candidate)]?.type === 'file') {
      return { schema: 'blogJson', targetPath: candidate };
    }
  }

  const mdxMatch = Object.entries(files).find(([filePath, value]) => {
    if (value?.type !== 'file') {
      return false;
    }

    const relative = filePath.startsWith(`${WORK_DIR}/`) ? filePath.slice(WORK_DIR.length + 1) : filePath;

    return /^content\/[^/]+\.(mdx|md)$/i.test(relative);
  });

  if (mdxMatch) {
    const relative = mdxMatch[0].startsWith(`${WORK_DIR}/`) ? mdxMatch[0].slice(WORK_DIR.length + 1) : mdxMatch[0];
    return { schema: 'contentMdx', targetPath: relative };
  }

  const appFile = files[toWorkspaceFilePath('src/App.tsx')];

  if (
    appFile?.type === 'file' &&
    (appFile.content.includes('THE MONOGRAPH') ||
      appFile.content.includes('NOVABUILDER_BLOG') ||
      appFile.content.includes(BLOG_ROUTE_MARKER) ||
      appFile.content.includes('BlogCatalogView') ||
      appFile.content.includes('Read in Feature View'))
  ) {
    return { schema: 'appMarker', targetPath: POSTS_DATA_RELATIVE_PATH };
  }

  return null;
}

export function inspectWorkspaceBlogStatus(files: FileMap): WorkspaceBlogStatus {
  const entries = Object.entries(files).filter(([, value]) => value?.type === 'file');

  if (entries.length === 0) {
    return 'empty';
  }

  if (detectWorkspaceBlogTarget(files)) {
    return 'blog-project';
  }

  return 'non-blog-project';
}

export function injectBlogRouteIntoAppTsx(source: string): { content: string; injected: boolean } {
  if (!source.trim()) {
    return { content: source, injected: false };
  }

  if (
    source.includes(BLOG_ROUTE_MARKER) ||
    source.includes('BlogCatalogView') ||
    source.includes("'/blog'") ||
    source.includes('"/blog"')
  ) {
    return { content: source, injected: true };
  }

  let transformed = source;
  let hasDefaultExport = false;
  let hasNamedExport = false;

  if (/export\s+default\s+function\s+App\s*\(\s*\)/.test(transformed)) {
    transformed = transformed.replace(/export\s+default\s+function\s+App\s*\(\s*\)/, 'function _NovaOriginalApp()');
    hasDefaultExport = true;
  } else if (/export\s+function\s+App\s*\(\s*\)/.test(transformed)) {
    transformed = transformed.replace(/export\s+function\s+App\s*\(\s*\)/, 'function _NovaOriginalApp()');
    hasNamedExport = true;
  } else if (/(?:^|\n)\s*function\s+App\s*\(\s*\)/.test(transformed)) {
    transformed = transformed.replace(/((?:^|\n)\s*)function\s+App\s*\(\s*\)/, '$1function _NovaOriginalApp()');

    if (/export\s+default\s+App\b/.test(transformed)) {
      hasDefaultExport = true;
      transformed = transformed.replace(/export\s+default\s+App\b;?/g, '');
    }

    if (/export\s*\{[^}]*\bApp\b[^}]*\}/.test(transformed)) {
      hasNamedExport = true;
    }
  } else if (/(?:^|\n)\s*(?:export\s+)?const\s+App\s*=\s*\(\s*\)\s*=>/.test(transformed)) {
    if (/(?:^|\n)\s*export\s+const\s+App\b/.test(transformed)) {
      hasNamedExport = true;
      transformed = transformed.replace(/((?:^|\n)\s*)export\s+const\s+App\b/, '$1const _NovaOriginalApp');
    } else {
      transformed = transformed.replace(/((?:^|\n)\s*)const\s+App\b/, '$1const _NovaOriginalApp');
    }

    if (/export\s+default\s+App\b/.test(transformed)) {
      hasDefaultExport = true;
      transformed = transformed.replace(/export\s+default\s+App\b;?/g, '');
    }
  } else {
    // Unrecognized custom App structure (class component, props signature, re-export, etc.)
    return { content: source, injected: false };
  }

  if (!hasDefaultExport && !hasNamedExport) {
    hasDefaultExport = true;
  }

  const importBlock = `import { useEffect as _useBlogEffect, useState as _useBlogState } from 'react';
import { BlogCatalogView as _BlogCatalogView } from './components/BlogCatalogView';
`;

  const directiveMatch = transformed.match(/^\s*(['"]use client['"];?\r?\n)/);

  if (directiveMatch) {
    transformed = `${directiveMatch[1]}${importBlock}${transformed.slice(directiveMatch[0].length)}`;
  } else {
    transformed = `${importBlock}${transformed}`;
  }

  const exportLines = [hasNamedExport ? 'export { App };' : '', hasDefaultExport ? 'export default App;' : '']
    .filter(Boolean)
    .join('\n');

  const routeWrapper = `
${BLOG_ROUTE_MARKER}
function App() {
  const [isBlogRoute, setIsBlogRoute] = _useBlogState(
    () => typeof window !== 'undefined' && window.location.pathname.startsWith('/blog'),
  );

  _useBlogEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const syncRoute = () => setIsBlogRoute(window.location.pathname.startsWith('/blog'));
    window.addEventListener('popstate', syncRoute);

    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  const navigateTo = (path: string) => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', path);
      setIsBlogRoute(path.startsWith('/blog'));
    }
  };

  if (isBlogRoute) {
    return (
      <div>
        <div style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 9999 }}>
          <button
            type="button"
            onClick={() => navigateTo('/')}
            style={{
              padding: '8px 14px',
              borderRadius: 10,
              border: '1px solid rgba(255,255,255,0.2)',
              background: '#130f28',
              color: '#e2e8f0',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Back to App
          </button>
        </div>
        <_BlogCatalogView />
      </div>
    );
  }

  return (
    <>
      <_NovaOriginalApp />
      <nav aria-label="Blog navigation" style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 9999 }}>
        <a
          href="/blog"
          onClick={(e) => {
            e.preventDefault();
            navigateTo('/blog');
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 14px',
            borderRadius: 10,
            border: '1px solid rgba(167,139,250,0.4)',
            background: '#1e1740',
            color: '#f5f3ff',
            fontSize: 12,
            fontWeight: 600,
            textDecoration: 'none',
            boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
          }}
        >
          Blog
        </a>
      </nav>
    </>
  );
}
${exportLines}
`;

  return {
    content: `${transformed.trimEnd()}\n${routeWrapper}`,
    injected: true,
  };
}

export function buildDefaultEditorialSeedPosts(): BlogSitePostRecord[] {
  return [
    {
      id: 'seed-architecture',
      slug: 'why-local-first-software-wins-on-speed',
      title: 'Why Local-First Software Is Quietly Winning Back Speed',
      excerpt:
        'When state lives close to the user and sync happens asynchronously, latency drops from hundreds of milliseconds to single-frame updates.',
      category: 'Architecture',
      author: 'Clara Jensen',
      readTime: '6 min read',
      publishedAt: 'Editorial Archive',
      coverImage: 'https://picsum.photos/seed/novabuilder-architecture/1200/630',
      metaTitle: 'Why Local-First Software Wins Back Speed',
      metaDescription: 'How local-first architectures deliver instant responsiveness and resilient offline editing.',
      language: 'English',
      keywords: ['local-first', 'architecture', 'performance'],
      sections: [
        {
          id: 'seed-s1',
          heading: 'Latency as a Product Feature',
          body: 'Responsive interfaces change how writers and engineers think. Removing round-trip stalls keeps focus unbroken across drafting and publishing.',
          kind: 'standard',
        },
      ],
    },
    {
      id: 'seed-editorial-grids',
      slug: 'crisp-editorial-grids-in-modern-web-apps',
      title: 'The Return of Crisp Editorial Grids in Modern Web Apps',
      excerpt:
        'Strong typographic scale and generous margins outperform decorative clutter whenever clarity and trust matter.',
      category: 'Design',
      author: 'Tariq Hassan',
      readTime: '5 min read',
      publishedAt: 'Editorial Archive',
      coverImage: 'https://picsum.photos/seed/novabuilder-minimal-studio/1200/630',
      metaTitle: 'Crisp Editorial Grids in Modern Web Apps',
      metaDescription: 'Design principles for readable, authoritative digital publications and developer blogs.',
      language: 'English',
      keywords: ['editorial design', 'typography', 'web grids'],
      sections: [
        {
          id: 'seed-s2',
          heading: 'Hierarchy Over Ornament',
          body: 'Readers scan headlines, lead summaries, and scannable subheadings first. Intentional whitespace gives every story room to breathe.',
          kind: 'standard',
        },
      ],
    },
  ];
}

export function buildBlogCatalogComponent(): string {
  return `import { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Mail, ArrowLeft } from 'lucide-react';
import { BLOG_POSTS, type BlogPostRecord } from '../data/blogPosts';

function renderParagraphs(body: string) {
  return body
    .split(/\\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block, index) => {
      const lines = block.split('\\n').map((l) => l.trim());

      if (lines.every((l) => /^[-*]\\s+/.test(l))) {
        return (
          <ul key={index} style={{ paddingLeft: 20, margin: '12px 0', display: 'grid', gap: 8, color: '#cbd5e1' }}>
            {lines.map((l, idx) => (
              <li key={idx}>{l.replace(/^[-*]\\s+/, '').replace(/\\*\\*(.*?)\\*\\*/g, '$1')}</li>
            ))}
          </ul>
        );
      }

      return (
        <div key={index} style={{ display: 'grid', gap: 8, margin: '10px 0' }}>
          {lines.map((line, idx) =>
            line.startsWith('### ') ? (
              <h3 key={idx} style={{ fontSize: 17, fontWeight: 700, color: '#f8fafc', marginTop: 10 }}>
                {line.slice(4)}
              </h3>
            ) : (
              <p key={idx} style={{ fontSize: 15.5, lineHeight: 1.75, color: '#cbd5e1' }}>
                {line}
              </p>
            ),
          )}
        </div>
      );
    });
}

export function BlogCatalogView({ siteTitle = 'THE MONOGRAPH' }: { siteTitle?: string }) {
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [activeSlug, setActiveSlug] = useState<string>(BLOG_POSTS[0]?.slug || '');
  const [subscribed, setSubscribed] = useState(false);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(BLOG_POSTS.map((p) => p.category).filter(Boolean)))],
    [],
  );

  const visiblePosts =
    selectedCategory === 'All' ? BLOG_POSTS : BLOG_POSTS.filter((post) => post.category === selectedCategory);

  const activePost: BlogPostRecord | undefined =
    BLOG_POSTS.find((p) => p.slug === activeSlug) || visiblePosts[0] || BLOG_POSTS[0];

  return (
    <div style={{ minHeight: '100vh', background: '#09090f', color: '#f3f4f8' }}>
      <header
        style={{
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          position: 'sticky',
          top: 0,
          background: 'rgba(9, 9, 15, 0.92)',
          backdropFilter: 'blur(12px)',
          zIndex: 20,
        }}
      >
        <div
          style={{
            maxWidth: 1120,
            margin: '0 auto',
            padding: '0 24px',
            height: 66,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 18 }}>
            <BookOpen size={18} color="#a78bfa" /> {siteTitle}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                style={{
                  padding: '6px 12px',
                  fontSize: 13,
                  borderRadius: 8,
                  border: '1px solid rgba(255,255,255,0.1)',
                  background: selectedCategory === cat ? '#7c3aed' : '#12131d',
                  color: '#ffffff',
                  cursor: 'pointer',
                }}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '40px 24px 72px' }}>
        {activePost && (
          <article
            style={{
              background: '#12131d',
              border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: 18,
              overflow: 'hidden',
              marginBottom: 36,
            }}
          >
            <div style={{ position: 'relative', maxHeight: 340, overflow: 'hidden', background: '#191b28' }}>
              <img
                src={activePost.coverImage}
                alt={activePost.title}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
                style={{ width: '100%', height: 320, objectFit: 'cover', display: 'block' }}
              />
            </div>
            <div style={{ padding: 28 }}>
              <div style={{ fontSize: 12, color: '#c4b5fd', fontWeight: 700, textTransform: 'uppercase' }}>
                {activePost.category} · {activePost.readTime} · {activePost.publishedAt}
              </div>
              <h1 style={{ fontSize: 'clamp(1.75rem, 3.4vw, 2.5rem)', fontWeight: 800, lineHeight: 1.15, margin: '10px 0' }}>
                {activePost.title}
              </h1>
              <div style={{ fontSize: 13, color: '#9ca3af', marginBottom: 18 }}>
                By {activePost.author} · /{activePost.slug}
              </div>
              <p style={{ fontSize: 16, color: '#e2e8f0', marginBottom: 22, lineHeight: 1.7 }}>{activePost.excerpt}</p>
              <div style={{ display: 'grid', gap: 20 }}>
                {activePost.sections.map((section) => (
                  <section
                    key={section.id}
                    style={{
                      paddingTop: 16,
                      borderTop: '1px solid rgba(255,255,255,0.08)',
                    }}
                  >
                    <h2 style={{ fontSize: 20, fontWeight: 700, color: '#ffffff', marginBottom: 8 }}>{section.heading}</h2>
                    {renderParagraphs(section.body)}
                  </section>
                ))}
              </div>
            </div>
          </article>
        )}

        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 20,
            marginBottom: 42,
          }}
        >
          {visiblePosts.map((post) => (
            <article
              key={post.slug}
              style={{
                background: '#12131d',
                border: post.slug === activePost?.slug ? '1px solid #8b5cf6' : '1px solid rgba(255,255,255,0.1)',
                borderRadius: 16,
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <div style={{ height: 156, background: '#191b28', overflow: 'hidden' }}>
                  <img
                    src={post.coverImage}
                    alt={post.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                </div>
                <div style={{ padding: 18 }}>
                  <div style={{ fontSize: 12, color: '#c4b5fd', fontWeight: 700 }}>
                    {post.category} · {post.readTime}
                  </div>
                  <h2 style={{ fontSize: 18, fontWeight: 700, margin: '8px 0' }}>{post.title}</h2>
                  <p style={{ fontSize: 13.5, color: '#9ca3af', lineHeight: 1.55 }}>{post.excerpt}</p>
                </div>
              </div>
              <div style={{ padding: '0 18px 18px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSlug(post.slug);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  style={{
                    width: '100%',
                    padding: '9px 14px',
                    borderRadius: 10,
                    border: '1px solid rgba(255,255,255,0.12)',
                    background: '#191b28',
                    color: '#f8fafc',
                    fontWeight: 600,
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  {post.slug === activePost?.slug ? 'Currently Reading' : 'Read Article'}
                </button>
              </div>
            </article>
          ))}
        </section>

        <section
          style={{
            background: '#12131d',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 16,
            padding: 24,
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700 }}>Editorial Dispatch Newsletter</h2>
            <p style={{ fontSize: 14, color: '#9ca3af' }}>Fresh guides and deep-dive essays delivered weekly.</p>
          </div>
          {subscribed ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#34d399', fontWeight: 600 }}>
              <CheckCircle2 size={18} /> Subscribed to the dispatch.
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubscribed(true);
              }}
              style={{ display: 'flex', gap: 10 }}
            >
              <input
                type="email"
                placeholder="reader@domain.com"
                required
                style={{
                  padding: '9px 12px',
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: '#09090f',
                  color: '#ffffff',
                }}
              />
              <button
                type="submit"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '9px 16px',
                  borderRadius: 10,
                  border: 'none',
                  background: '#7c3aed',
                  color: '#ffffff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Mail size={15} /> Subscribe
              </button>
            </form>
          )}
        </section>
        <div style={{ marginTop: 18, fontSize: 12, color: '#64748b', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ArrowLeft size={12} /> Powered by NovaBuilder Editorial Publishing
        </div>
      </main>
    </div>
  );
}
`;
}

export function buildBlogAppTsx(siteTitle = 'THE MONOGRAPH'): string {
  return `import { BlogCatalogView } from './components/BlogCatalogView';

export default function App() {
  return <BlogCatalogView siteTitle=${JSON.stringify(siteTitle)} />;
}
`;
}

export function buildBlogPostsJsonLd(posts: BlogSitePostRecord[]): string {
  if (!posts || posts.length === 0) {
    return '';
  }

  const lead = posts[0];

  const schemas: any[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: lead.title,
      description: lead.excerpt || lead.title,
      image: lead.coverImage,
      author: {
        '@type': 'Person',
        name: lead.author || 'NovaBuilder Editorial',
      },
      datePublished: lead.publishedAt || new Date().toISOString(),
      dateModified: lead.publishedAt || new Date().toISOString(),
    },
  ];

  const faqSections = (lead.sections || []).filter(
    (s) => s.heading.toLowerCase().includes('faq') || s.heading.toLowerCase().includes('question'),
  );

  if (faqSections.length > 0) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqSections.map((s) => ({
        '@type': 'Question',
        name: s.heading,
        acceptedAnswer: {
          '@type': 'Answer',
          text: s.body,
        },
      })),
    });
  }

  return `<script type="application/ld+json">\n${JSON.stringify(schemas, null, 2)}\n    </script>`;
}

export function buildStandaloneBlogHtml(posts: BlogSitePostRecord[], siteTitle = 'NovaBuilder Blog'): string {
  const safeTitle = siteTitle.replace(/[<>&"]/g, '');
  const escapedData = JSON.stringify(posts).replace(/<\/script/gi, '<\\/script');
  const jsonLd = buildBlogPostsJsonLd(posts);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
    ${jsonLd}
    <style>
      body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #09090f; color: #f8fafc; line-height: 1.6; }
      .wrap { max-width: 960px; margin: 0 auto; padding: 36px 20px 64px; }
      .card { background: #12131d; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; overflow: hidden; margin-bottom: 24px; }
      .cover { width: 100%; max-height: 300px; object-fit: cover; display: block; background: #191b28; }
      .body { padding: 24px; }
      .meta { font-size: 12px; color: #c4b5fd; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
      h1 { font-size: 2rem; margin: 10px 0; }
      h2 { font-size: 1.3rem; margin: 20px 0 8px; }
      p, li { color: #cbd5e1; }
    </style>
  </head>
  <body>
    <main class="wrap" id="blog-root"></main>
    <script>
      const posts = ${escapedData};
      const esc = (v) => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      const root = document.getElementById('blog-root');
      root.innerHTML = posts.map(post => \`
        <article class="card">
          <img class="cover" src="\${esc(post.coverImage)}" alt="\${esc(post.title)}" referrerpolicy="no-referrer" onerror="this.style.display='none'" />
          <div class="body">
            <div class="meta">\${esc(post.category)} · \${esc(post.author)} · \${esc(post.readTime)}</div>
            <h1>\${esc(post.title)}</h1>
            <p>\${esc(post.excerpt)}</p>
            \${(post.sections || []).map(sec => \`
              <section>
                <h2>\${esc(sec.heading)}</h2>
                <p>\${esc(sec.body).replace(/\\n/g, '<br/>')}</p>
              </section>
            \`).join('')}
          </div>
        </article>
      \`).join('');
    </script>
  </body>
</html>
`;
}

export function buildEditorialBlogSiteFiles(
  posts: BlogSitePostRecord[],
  siteTitle = 'The Monograph — Editorial Blog',
): Array<{ path: string; content: string }> {
  const packageJson = JSON.stringify(
    {
      name: 'novabuilder-editorial-blog',
      private: true,
      version: '0.1.0',
      type: 'module',
      scripts: {
        dev: 'vite --host 0.0.0.0',
        build: 'vite build',
        preview: 'vite preview',
      },
      dependencies: {
        'lucide-react': '^0.475.0',
        react: '^18.3.1',
        'react-dom': '^18.3.1',
      },
      devDependencies: {
        '@types/react': '^18.3.12',
        '@types/react-dom': '^18.3.1',
        '@vitejs/plugin-react': '^4.3.4',
        vite: '^5.4.11',
      },
    },
    null,
    2,
  );

  const viteConfig = `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
});
`;

  const leadPost = posts[0];
  const htmlTitle = (leadPost?.metaTitle || siteTitle).replace(/[<>&"]/g, '');

  const htmlDescription = (
    leadPost?.metaDescription ||
    leadPost?.excerpt ||
    'Editorial blog powered by NovaBuilder'
  ).replace(/[<>&"]/g, '');

  const siteJsonLd = buildBlogPostsJsonLd(posts);

  const indexHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${htmlTitle}</title>
    <meta name="description" content="${htmlDescription}" />
    ${siteJsonLd}
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;

  const mainTsx = `import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
`;

  const indexCss = `*,
*::before,
*::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  min-height: 100vh;
  background: #09090f;
  color: #f3f4f8;
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  -webkit-font-smoothing: antialiased;
}
`;

  return [
    { path: 'package.json', content: packageJson },
    { path: 'vite.config.ts', content: viteConfig },
    { path: 'index.html', content: indexHtml },
    { path: 'src/main.tsx', content: mainTsx },
    { path: 'src/index.css', content: indexCss },
    { path: POSTS_DATA_RELATIVE_PATH, content: renderBlogPostsModule(posts) },
    { path: 'src/components/BlogCatalogView.tsx', content: buildBlogCatalogComponent() },
    { path: 'src/App.tsx', content: buildBlogAppTsx(siteTitle) },
    { path: 'public/blog.html', content: buildStandaloneBlogHtml(posts, siteTitle) },
  ];
}

export async function insertDraftIntoActiveBlogProject(draft: BlogArticleDraft): Promise<{
  slug: string;
  targetPath: string;
  updatedExisting: boolean;
}> {
  const files = workbenchStore.files.get();
  const detected = detectWorkspaceBlogTarget(files);
  const incomingPost = buildBlogPostRecord(draft);
  const previousSlug = draft.publishedToProject?.slug;

  if (detected?.schema === 'contentMdx') {
    const contentFiles = Object.entries(files).filter(([filePath, val]) => {
      if (val?.type !== 'file') {
        return false;
      }

      const rel = filePath.startsWith(`${WORK_DIR}/`) ? filePath.slice(WORK_DIR.length + 1) : filePath;

      return /^content\/[^/]+\.(mdx|md)$/i.test(rel);
    });

    const otherUsedSlugs = new Set<string>();

    let matchedPrevRel: string | undefined;

    for (const [filePath] of contentFiles) {
      const rel = filePath.startsWith(`${WORK_DIR}/`) ? filePath.slice(WORK_DIR.length + 1) : filePath;
      const fileSlug = rel.replace(/^content\//i, '').replace(/\.(mdx|md)$/i, '');

      if (previousSlug && fileSlug === previousSlug) {
        matchedPrevRel = rel;
      } else {
        otherUsedSlugs.add(fileSlug);
      }
    }

    const resolvedSlug = makeUniqueSlug(incomingPost.slug, otherUsedSlugs);
    const savedCoverUrl = await saveBinaryCoverIfBase64(draft.coverImage, resolvedSlug);

    const mdxDraft: BlogArticleDraft = {
      ...draft,
      slug: resolvedSlug,
      coverImage: savedCoverUrl || draft.coverImage,
    };

    const mdxRelativePath = `content/${resolvedSlug}.mdx`;
    const mdxFullPath = toWorkspaceFilePath(mdxRelativePath);

    await workbenchStore.saveFileContent(mdxFullPath, compileDraftToMarkdown(mdxDraft));
    workbenchStore.showWorkbench.set(true);
    workbenchStore.setSelectedFile(mdxFullPath);

    return {
      slug: resolvedSlug,
      targetPath: mdxRelativePath,
      updatedExisting: Boolean(matchedPrevRel),
    };
  }

  if (detected?.schema === 'blogJson') {
    const jsonPath = toWorkspaceFilePath(detected.targetPath);
    const existingJsonFile = files[jsonPath];

    let existingPosts: BlogSitePostRecord[] = [];
    let wrappedKey: string | null = null;
    let baseObject: Record<string, unknown> | null = null;

    if (existingJsonFile?.type === 'file') {
      try {
        const parsed = JSON.parse(existingJsonFile.content);

        if (Array.isArray(parsed)) {
          existingPosts = parsed as BlogSitePostRecord[];
        } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { posts?: unknown }).posts)) {
          existingPosts = (parsed as { posts: BlogSitePostRecord[] }).posts;
          wrappedKey = 'posts';
          baseObject = parsed as Record<string, unknown>;
        }
      } catch {
        existingPosts = [];
      }
    }

    const { posts, replaced, resolvedSlug } = upsertPostIntoList(existingPosts, incomingPost, previousSlug);
    const savedCoverUrl = await saveBinaryCoverIfBase64(draft.coverImage, resolvedSlug);

    const finalPosts = savedCoverUrl
      ? posts.map((p) => (p.slug === resolvedSlug ? { ...p, coverImage: savedCoverUrl } : p))
      : posts;

    const nextJsonContent =
      wrappedKey && baseObject
        ? JSON.stringify({ ...baseObject, [wrappedKey]: finalPosts }, null, 2)
        : JSON.stringify(finalPosts, null, 2);

    await workbenchStore.saveFileContent(jsonPath, nextJsonContent);
    await workbenchStore.saveFileContent(
      toWorkspaceFilePath('public/blog.html'),
      buildStandaloneBlogHtml(finalPosts, 'THE MONOGRAPH'),
    );

    workbenchStore.showWorkbench.set(true);
    workbenchStore.setSelectedFile(jsonPath);

    return {
      slug: resolvedSlug,
      targetPath: detected.targetPath,
      updatedExisting: replaced,
    };
  }

  const targetRelativePath = detected?.schema === 'postsTs' ? detected.targetPath : POSTS_DATA_RELATIVE_PATH;
  const dataPath = toWorkspaceFilePath(targetRelativePath);
  const existingDataFile = files[dataPath];

  const existingPosts =
    existingDataFile?.type === 'file'
      ? parseBlogPostsFromModule(existingDataFile.content)
      : buildDefaultEditorialSeedPosts();

  const { posts, replaced, resolvedSlug } = upsertPostIntoList(existingPosts, incomingPost, previousSlug);
  const savedCoverUrl = await saveBinaryCoverIfBase64(draft.coverImage, resolvedSlug);

  const finalPosts = savedCoverUrl
    ? posts.map((p) => (p.slug === resolvedSlug ? { ...p, coverImage: savedCoverUrl } : p))
    : posts;

  await workbenchStore.saveFileContent(dataPath, renderBlogPostsModule(finalPosts));

  // If upgrading an inline editorial-magazine starter project or missing BlogCatalogView, wire it cleanly.
  const catalogPath = toWorkspaceFilePath('src/components/BlogCatalogView.tsx');
  const appPath = toWorkspaceFilePath('src/App.tsx');
  const appFile = files[appPath];

  if (!files[catalogPath] && targetRelativePath === POSTS_DATA_RELATIVE_PATH) {
    await workbenchStore.saveFileContent(catalogPath, buildBlogCatalogComponent());
  }

  if (
    appFile?.type === 'file' &&
    !appFile.content.includes('BlogCatalogView') &&
    targetRelativePath === POSTS_DATA_RELATIVE_PATH
  ) {
    const appInjected = injectBlogRouteIntoAppTsx(appFile.content);

    if (appInjected.injected && appInjected.content !== appFile.content) {
      await workbenchStore.saveFileContent(appPath, appInjected.content);
    }
  }

  await workbenchStore.saveFileContent(
    toWorkspaceFilePath('public/blog.html'),
    buildStandaloneBlogHtml(finalPosts, 'THE MONOGRAPH'),
  );

  workbenchStore.showWorkbench.set(true);
  workbenchStore.setSelectedFile(dataPath);

  return {
    slug: resolvedSlug,
    targetPath: targetRelativePath,
    updatedExisting: replaced,
  };
}

export async function scaffoldBlogRouteInActiveProject(draft: BlogArticleDraft): Promise<{
  slug: string;
  targetPath: string;
  updatedExisting: boolean;
}> {
  const files = workbenchStore.files.get();
  const dataPath = toWorkspaceFilePath(POSTS_DATA_RELATIVE_PATH);
  const existingDataFile = files[dataPath];
  const incomingPost = buildBlogPostRecord(draft);
  const existingPosts = existingDataFile?.type === 'file' ? parseBlogPostsFromModule(existingDataFile.content) : [];

  const { posts, replaced, resolvedSlug } = upsertPostIntoList(
    existingPosts,
    incomingPost,
    draft.publishedToProject?.slug,
  );

  const savedCoverUrl = await saveBinaryCoverIfBase64(draft.coverImage, resolvedSlug);

  const finalPosts = savedCoverUrl
    ? posts.map((p) => (p.slug === resolvedSlug ? { ...p, coverImage: savedCoverUrl } : p))
    : posts;

  await workbenchStore.saveFileContent(dataPath, renderBlogPostsModule(finalPosts));
  await workbenchStore.saveFileContent(
    toWorkspaceFilePath('src/components/BlogCatalogView.tsx'),
    buildBlogCatalogComponent(),
  );

  const appPath = toWorkspaceFilePath('src/App.tsx');
  const appFile = files[appPath];

  if (appFile?.type === 'file') {
    const routeResult = injectBlogRouteIntoAppTsx(appFile.content);

    if (routeResult.injected && routeResult.content !== appFile.content) {
      await workbenchStore.saveFileContent(appPath, routeResult.content);
    }
  }

  await workbenchStore.saveFileContent(
    toWorkspaceFilePath('public/blog.html'),
    buildStandaloneBlogHtml(finalPosts, `${draft.category || 'Editorial'} Blog`),
  );

  workbenchStore.showWorkbench.set(true);
  workbenchStore.setSelectedFile(dataPath);

  return {
    slug: resolvedSlug,
    targetPath: 'public/blog.html',
    updatedExisting: replaced,
  };
}

export async function launchNewBlogSiteWithDraft(
  draft: BlogArticleDraft,
  navigate: (to: string) => void,
): Promise<{
  chatId: string;
  urlId: string;
  slug: string;
  targetPath: string;
}> {
  const database = db ?? (await openDatabase());

  if (!database) {
    throw new Error('Project storage is unavailable. Enable browser storage and try again.');
  }

  const incomingPost = buildBlogPostRecord(draft);
  const binaryCover = extractBase64ImageAsset(draft.coverImage, incomingPost.slug);

  if (binaryCover) {
    incomingPost.coverImage = binaryCover.publicUrl;
  }

  const posts = [incomingPost, ...buildDefaultEditorialSeedPosts().filter((p) => p.slug !== incomingPost.slug)];
  const siteTitle = draft.category ? `The Monograph · ${draft.category}` : 'The Monograph — Editorial Blog';
  const projectFiles = buildEditorialBlogSiteFiles(posts, siteTitle);

  const assistantText = `
NovaBuilder created a live Editorial Blog site pre-loaded with your article "${incomingPost.title}".
<boltArtifact id="blog-site-files" title="${incomingPost.title} — Blog Site" type="bundled">
${projectFiles
  .map(
    (file) =>
      `<boltAction type="file" filePath="${file.path}">
${file.content}
</boltAction>`,
  )
  .join('\n')}
</boltArtifact>
`;

  const commandActions = createCommandActionsString(await detectProjectCommands(projectFiles));

  const setupText = commandActions
    ? `<boltArtifact id="project-setup" title="Project Setup" type="bundled">${commandActions}\n</boltArtifact>`
    : '';

  const userMessage = createMessage({
    role: 'user',
    text: `Launch a new Editorial Blog site with the article "${incomingPost.title}".`,
  });

  const assistantMessage = createMessage({ role: 'assistant', text: assistantText });
  const setupMessage = setupText ? createMessage({ role: 'assistant', text: setupText }) : undefined;
  const starterMessages = [userMessage, assistantMessage, ...(setupMessage ? [setupMessage] : [])];

  const chatTitle = `Blog: ${incomingPost.title.slice(0, 48)}`;
  const urlId = await createChatFromMessages(database, chatTitle, starterMessages as UIMessage[]);
  const chat = await getMessagesByUrlIdRaw(database, urlId);

  if (!chat) {
    throw new Error('The blog site project was created but could not be loaded. Please try again.');
  }

  const snapshotFiles: FileMap = {};

  for (const file of projectFiles) {
    const filePath = `${WORK_DIR}/${file.path}`;
    const pathParts = filePath.split('/');

    for (let index = 2; index < pathParts.length - 1; index++) {
      const folderPath = pathParts.slice(0, index + 1).join('/');
      snapshotFiles[folderPath] = { type: 'folder' };
    }

    snapshotFiles[filePath] = { type: 'file', content: file.content, isBinary: false };
  }

  if (binaryCover) {
    const coverPath = `${WORK_DIR}/${binaryCover.relativePath}`;
    const pathParts = coverPath.split('/');

    for (let index = 2; index < pathParts.length - 1; index++) {
      const folderPath = pathParts.slice(0, index + 1).join('/');
      snapshotFiles[folderPath] = { type: 'folder' };
    }

    snapshotFiles[coverPath] = { type: 'file', content: binaryCover.base64, isBinary: true };
  }

  await setSnapshot(database, chat.id, {
    chatIndex: assistantMessage.id!,
    files: snapshotFiles,
    preserveMessagesOnRestore: true,
  });

  navigate(`/chat/${urlId}`);

  return {
    chatId: chat.id,
    urlId,
    slug: incomingPost.slug,
    targetPath: POSTS_DATA_RELATIVE_PATH,
  };
}
