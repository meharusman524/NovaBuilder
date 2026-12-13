import type { UIMessage } from 'ai';
import {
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

const POSTS_DATA_RELATIVE_PATH = 'src/data/blogPosts.ts';
const POSTS_START_MARKER = '/* NOVABUILDER_BLOG_POSTS_START */';
const POSTS_END_MARKER = '/* NOVABUILDER_BLOG_POSTS_END */';

export function toWorkspaceFilePath(relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, '');
  return `${WORK_DIR}/${clean}`;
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

export function upsertPostIntoList(
  existingPosts: BlogSitePostRecord[],
  incoming: BlogSitePostRecord,
  previousSlug?: string,
): { posts: BlogSitePostRecord[]; replaced: boolean } {
  const matchSlugs = new Set([incoming.slug, ...(previousSlug ? [previousSlug] : [])].filter(Boolean));

  const matchIndex = existingPosts.findIndex(
    (post) => matchSlugs.has(post.slug) || (incoming.id && post.id === incoming.id),
  );

  if (matchIndex >= 0) {
    const updated = [...existingPosts];
    updated[matchIndex] = incoming;

    return { posts: updated, replaced: true };
  }

  return { posts: [incoming, ...existingPosts], replaced: false };
}

export function inspectWorkspaceBlogStatus(files: FileMap): WorkspaceBlogStatus {
  const entries = Object.entries(files).filter(([, value]) => value?.type === 'file');

  if (entries.length === 0) {
    return 'empty';
  }

  const blogDataFile = files[toWorkspaceFilePath(POSTS_DATA_RELATIVE_PATH)];

  if (blogDataFile?.type === 'file') {
    return 'blog-project';
  }

  const appFile = files[toWorkspaceFilePath('src/App.tsx')];

  if (
    appFile?.type === 'file' &&
    (appFile.content.includes('THE MONOGRAPH') ||
      appFile.content.includes('NOVABUILDER_BLOG') ||
      appFile.content.includes('Read in Feature View'))
  ) {
    return 'blog-project';
  }

  return 'non-blog-project';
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

export function buildStandaloneBlogHtml(posts: BlogSitePostRecord[], siteTitle = 'NovaBuilder Blog'): string {
  const safeTitle = siteTitle.replace(/[<>&"]/g, '');
  const escapedData = JSON.stringify(posts).replace(/<\/script/gi, '<\\/script');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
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

  const indexHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${htmlTitle}</title>
    <meta name="description" content="${htmlDescription}" />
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
  const dataPath = toWorkspaceFilePath(POSTS_DATA_RELATIVE_PATH);
  const existingDataFile = files[dataPath];

  const incomingPost = buildBlogPostRecord(draft);
  const previousSlug = draft.publishedToProject?.slug;

  let existingPosts: BlogSitePostRecord[] = [];

  const hasBlogDataModule = existingDataFile?.type === 'file';

  if (hasBlogDataModule) {
    existingPosts = parseBlogPostsFromModule(existingDataFile.content);
  } else {
    existingPosts = buildDefaultEditorialSeedPosts();
  }

  const { posts, replaced } = upsertPostIntoList(existingPosts, incomingPost, previousSlug);

  await workbenchStore.saveFileContent(dataPath, renderBlogPostsModule(posts));

  // If upgrading an inline editorial-magazine starter project or missing BlogCatalogView, wire it cleanly.
  const catalogPath = toWorkspaceFilePath('src/components/BlogCatalogView.tsx');
  const appPath = toWorkspaceFilePath('src/App.tsx');
  const appFile = files[appPath];

  if (!files[catalogPath]) {
    await workbenchStore.saveFileContent(catalogPath, buildBlogCatalogComponent());
  }

  if (appFile?.type === 'file' && !appFile.content.includes('BlogCatalogView')) {
    await workbenchStore.saveFileContent(appPath, buildBlogAppTsx('THE MONOGRAPH'));
  }

  await workbenchStore.saveFileContent(
    toWorkspaceFilePath('public/blog.html'),
    buildStandaloneBlogHtml(posts, 'THE MONOGRAPH'),
  );

  workbenchStore.showWorkbench.set(true);
  workbenchStore.setSelectedFile(dataPath);

  return {
    slug: incomingPost.slug,
    targetPath: POSTS_DATA_RELATIVE_PATH,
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
  const { posts, replaced } = upsertPostIntoList(existingPosts, incomingPost, draft.publishedToProject?.slug);

  await workbenchStore.saveFileContent(dataPath, renderBlogPostsModule(posts));
  await workbenchStore.saveFileContent(
    toWorkspaceFilePath('src/components/BlogCatalogView.tsx'),
    buildBlogCatalogComponent(),
  );
  await workbenchStore.saveFileContent(
    toWorkspaceFilePath('public/blog.html'),
    buildStandaloneBlogHtml(posts, `${draft.category || 'Editorial'} Blog`),
  );

  workbenchStore.showWorkbench.set(true);
  workbenchStore.setSelectedFile(dataPath);

  return {
    slug: incomingPost.slug,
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
