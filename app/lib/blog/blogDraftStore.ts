import { atom } from 'nanostores';
import type {
  BlogArticleDraft,
  BlogArticleMetrics,
  BlogLanguage,
  BlogLength,
  BlogSection,
  BlogTone,
} from '~/types/blog';

const DRAFTS_STORAGE_KEY = 'novabuilder_blog_drafts_v1';
const ACTIVE_DRAFT_ID_STORAGE_KEY = 'novabuilder_active_blog_draft_id_v1';
const BLOGGER_SITE_PREFS_STORAGE_KEY = 'novabuilder_blogger_site_prefs_v1';
const WORDPRESS_SITE_PREFS_STORAGE_KEY = 'novabuilder_wordpress_site_prefs_v1';

export interface SavedBloggerSitePrefs {
  blogId: string;
  blogName?: string;
  blogUrl?: string;
}

export interface SavedWordPressSitePrefs {
  siteUrl: string;
  username: string;
}

export const BLOG_LANGUAGES: BlogLanguage[] = ['English', 'Hinglish', 'Urdu', 'Hindi', 'Spanish', 'Arabic'];

export const BLOG_TONES: BlogTone[] = ['Professional', 'Conversational', 'Editorial', 'Technical', 'Persuasive'];

export const BLOG_LENGTH_OPTIONS: Array<{ id: BlogLength; label: string; targetWords: string }> = [
  { id: 'short', label: 'Short', targetWords: '~600 words' },
  { id: 'standard', label: 'Standard', targetWords: '~1,200 words' },
  { id: 'long', label: 'Long-Form', targetWords: '~2,000 words' },
];

export const CURATED_COVER_PRESETS: Array<{ id: string; label: string; url: string }> = [
  {
    id: 'editorial-desk',
    label: 'Editorial Workspace',
    url: 'https://picsum.photos/seed/novabuilder-editorial-desk/1200/630',
  },
  {
    id: 'tech-architecture',
    label: 'Modern Architecture',
    url: 'https://picsum.photos/seed/novabuilder-architecture/1200/630',
  },
  {
    id: 'minimal-studio',
    label: 'Minimal Studio',
    url: 'https://picsum.photos/seed/novabuilder-minimal-studio/1200/630',
  },
  {
    id: 'startup-notes',
    label: 'Founder Notes',
    url: 'https://picsum.photos/seed/novabuilder-founder-notes/1200/630',
  },
];

export const blogDraftsStore = atom<BlogArticleDraft[]>([]);
export const activeBlogDraftIdStore = atom<string>('');

let initialized = false;

export function createId(prefix = 'blog'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function slugifyTitle(value: string): string {
  const trimmed = value.trim();

  if (!trimmed) {
    return 'untitled-article';
  }

  const normalized = trimmed
    .toLowerCase()
    .replace(/['’"]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return normalized || `article-${Date.now().toString(36)}`;
}

export function isRtlLanguage(lang?: BlogLanguage | string): boolean {
  const lower = (lang || '').toLowerCase();
  return lower === 'urdu' || lower === 'arabic';
}

export function compileDraftToJsonLd(draft: BlogArticleDraft): string {
  const coverUrl =
    sanitizeCoverImageUrl(draft.coverImage) || `https://picsum.photos/seed/${slugifyTitle(draft.slug)}/1200/630`;

  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: draft.title,
    description: draft.metaDescription || draft.excerpt,
    image: coverUrl,
    author: {
      '@type': 'Person',
      name: draft.author || 'NovaBuilder Editorial',
    },
    datePublished: draft.updatedAt,
    dateModified: draft.updatedAt,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': `https://yourblog.com/blog/${draft.slug}`,
    },
  };

  const faqSection = draft.sections.find(
    (s) => s.kind === 'faq' || s.heading.toLowerCase().includes('faq') || s.heading.toLowerCase().includes('questions'),
  );

  let faqSchema: Record<string, unknown> | null = null;

  if (faqSection) {
    faqSchema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: faqSection.heading,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faqSection.body,
          },
        },
      ],
    };
  }

  const scripts = [JSON.stringify(articleSchema, null, 2)];

  if (faqSchema) {
    scripts.push(JSON.stringify(faqSchema, null, 2));
  }

  return scripts.map((s) => `<script type="application/ld+json">\n${s}\n</script>`).join('\n');
}

export function compileDraftToJson(draft: BlogArticleDraft): string {
  return JSON.stringify(draft, null, 2);
}

export function getDefaultCoverImage(slug: string): string {
  const safeSeed = slugifyTitle(slug || 'editorial-story');
  return `https://picsum.photos/seed/${encodeURIComponent(safeSeed)}/1200/630`;
}

export function isDeterministicSeedCover(url: string): boolean {
  const trimmed = url.trim();
  return !trimmed || trimmed.startsWith('https://picsum.photos/seed/');
}

export function isUploadedCoverImage(url: string): boolean {
  return url.trim().toLowerCase().startsWith('data:image/');
}

export function sanitizeCoverImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();

  if (!trimmed) {
    return '';
  }

  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Reject malformed or unsafe schemes (e.g. javascript:)
  }

  return '';
}

const MAX_UPLOAD_SOURCE_BYTES = 10 * 1024 * 1024;
const MAX_LOCALSTORAGE_IMAGE_DATA_URL_LENGTH = 1_500_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };

    reader.onerror = () => {
      reject(new Error('Failed to read the selected image file.'));
    };

    reader.readAsDataURL(file);
  });
}

function optimizeImageDataUrl(rawDataUrl: string, mimeType: string): Promise<string> {
  if (
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    mimeType === 'image/gif' ||
    rawDataUrl.length <= 240_000
  ) {
    return Promise.resolve(rawDataUrl);
  }

  return new Promise((resolve) => {
    const img = new Image();

    img.onload = () => {
      try {
        const maxWidth = 1600;
        const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');

        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);

        const targetMime = mimeType === 'image/png' ? 'image/webp' : 'image/jpeg';
        const compressed = canvas.toDataURL(targetMime, 0.85);
        resolve(
          compressed.startsWith('data:image/') && compressed.length < rawDataUrl.length ? compressed : rawDataUrl,
        );
      } catch {
        resolve(rawDataUrl);
      }
    };

    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

export async function readCustomCoverImageFile(file: File): Promise<string> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, GIF, or AVIF).');
  }

  if (file.type === 'image/svg+xml') {
    throw new Error('SVG files cannot be used as cover images. Please choose PNG, JPG, WebP, GIF, or AVIF.');
  }

  if (file.size > MAX_UPLOAD_SOURCE_BYTES) {
    throw new Error('Image file is too large (max 10 MB).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const optimized = await optimizeImageDataUrl(rawDataUrl, file.type);

  if (optimized.length > MAX_LOCALSTORAGE_IMAGE_DATA_URL_LENGTH) {
    throw new Error('Processed image is too large to save in draft storage. Please choose a smaller image.');
  }

  return optimized;
}

export function createEmptyDraft(overrides?: Partial<BlogArticleDraft>): BlogArticleDraft {
  const topic = overrides?.topic?.trim() || '';
  const title = overrides?.title?.trim() || (topic ? topic : 'Untitled Blog Article');
  const slug = overrides?.slug?.trim() || slugifyTitle(title);

  return {
    id: overrides?.id || createId('draft'),
    topic,
    title,
    titleSuggestions: overrides?.titleSuggestions || [],
    slug,
    metaTitle: overrides?.metaTitle || (topic ? topic.slice(0, 60) : ''),
    metaDescription: overrides?.metaDescription || '',
    excerpt: overrides?.excerpt || '',
    coverImage: overrides?.coverImage !== undefined ? overrides.coverImage : getDefaultCoverImage(slug),
    category: overrides?.category || 'Guides',
    author: overrides?.author || 'NovaBuilder Editorial',
    language: overrides?.language || 'English',
    tone: overrides?.tone || 'Editorial',
    targetLength: overrides?.targetLength || 'standard',
    audience: overrides?.audience || 'Founders, developers, and digital creators',
    keywords: overrides?.keywords || [],
    sections: overrides?.sections || [],
    bloggerLayout: overrides?.bloggerLayout || 'standard',
    templateId: overrides?.templateId,
    publishedToProject: overrides?.publishedToProject,
    publishedToBlogger: overrides?.publishedToBlogger,
    updatedAt: overrides?.updatedAt || new Date().toISOString(),
  };
}

export function loadSavedBloggerSitePrefs(): SavedBloggerSitePrefs {
  if (typeof window === 'undefined') {
    return { blogId: '' };
  }

  try {
    const raw = localStorage.getItem(BLOGGER_SITE_PREFS_STORAGE_KEY);

    if (!raw) {
      return { blogId: '' };
    }

    const parsed = JSON.parse(raw) as Partial<SavedBloggerSitePrefs>;

    return {
      blogId: typeof parsed.blogId === 'string' ? parsed.blogId : '',
      blogName: typeof parsed.blogName === 'string' ? parsed.blogName : undefined,
      blogUrl: typeof parsed.blogUrl === 'string' ? parsed.blogUrl : undefined,
    };
  } catch {
    return { blogId: '' };
  }
}

export function saveBloggerSitePrefs(prefs: SavedBloggerSitePrefs): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(
      BLOGGER_SITE_PREFS_STORAGE_KEY,
      JSON.stringify({
        blogId: prefs.blogId.trim(),
        blogName: prefs.blogName?.trim() || undefined,
        blogUrl: prefs.blogUrl?.trim() || undefined,
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearBloggerSitePrefs(): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    localStorage.removeItem(BLOGGER_SITE_PREFS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedWordPressSitePrefs(): SavedWordPressSitePrefs {
  if (typeof window === 'undefined') {
    return { siteUrl: '', username: '' };
  }

  try {
    const raw = localStorage.getItem(WORDPRESS_SITE_PREFS_STORAGE_KEY);

    if (!raw) {
      return { siteUrl: '', username: '' };
    }

    const parsed = JSON.parse(raw) as Partial<SavedWordPressSitePrefs>;

    return {
      siteUrl: typeof parsed.siteUrl === 'string' ? parsed.siteUrl : '',
      username: typeof parsed.username === 'string' ? parsed.username : '',
    };
  } catch {
    return { siteUrl: '', username: '' };
  }
}

export function saveWordPressSitePrefs(prefs: SavedWordPressSitePrefs): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(
      WORDPRESS_SITE_PREFS_STORAGE_KEY,
      JSON.stringify({
        siteUrl: prefs.siteUrl.trim(),
        username: prefs.username.trim(),
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

function persistDrafts(drafts: BlogArticleDraft[], activeId: string) {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(drafts.slice(0, 25)));
    localStorage.setItem(ACTIVE_DRAFT_ID_STORAGE_KEY, activeId);
  } catch (error: any) {
    if (
      error?.name === 'QuotaExceededError' ||
      error?.code === 22 ||
      error?.code === 1014 ||
      error?.number === -2147024882
    ) {
      window.dispatchEvent(
        new CustomEvent('novabuilder:storage-quota-exceeded', {
          detail: { message: 'Local storage quota exceeded. Changes are kept in memory only.' },
        }),
      );
    }
  }
}

export function initBlogDrafts(): BlogArticleDraft {
  if (initialized && blogDraftsStore.get().length > 0) {
    const existingActive =
      blogDraftsStore.get().find((d) => d.id === activeBlogDraftIdStore.get()) || blogDraftsStore.get()[0];
    return existingActive;
  }

  initialized = true;

  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
      const savedActiveId = localStorage.getItem(ACTIVE_DRAFT_ID_STORAGE_KEY) || '';

      if (raw) {
        const parsed = JSON.parse(raw) as BlogArticleDraft[];

        if (Array.isArray(parsed) && parsed.length > 0) {
          const normalized = parsed.map((item) => createEmptyDraft(item));
          const active = normalized.find((d) => d.id === savedActiveId) || normalized[0];
          blogDraftsStore.set(normalized);
          activeBlogDraftIdStore.set(active.id);

          return active;
        }
      }
    } catch {
      // Fall back to fresh draft
    }
  }

  const initial = createEmptyDraft();
  blogDraftsStore.set([initial]);
  activeBlogDraftIdStore.set(initial.id);
  persistDrafts([initial], initial.id);

  return initial;
}

export function upsertBlogDraft(nextDraft: BlogArticleDraft): BlogArticleDraft {
  const nextSlug = slugifyTitle(nextDraft.slug || nextDraft.title);

  const stamped: BlogArticleDraft = {
    ...nextDraft,
    slug: nextSlug,
    coverImage: nextDraft.coverImage !== undefined ? nextDraft.coverImage : getDefaultCoverImage(nextSlug),
    updatedAt: new Date().toISOString(),
  };

  const current = blogDraftsStore.get();
  const exists = current.some((item) => item.id === stamped.id);
  const updated = exists ? current.map((item) => (item.id === stamped.id ? stamped : item)) : [stamped, ...current];

  blogDraftsStore.set(updated);
  activeBlogDraftIdStore.set(stamped.id);
  persistDrafts(updated, stamped.id);

  return stamped;
}

export function selectBlogDraft(id: string): BlogArticleDraft | undefined {
  const found = blogDraftsStore.get().find((item) => item.id === id);

  if (found) {
    activeBlogDraftIdStore.set(found.id);
    persistDrafts(blogDraftsStore.get(), found.id);
  }

  return found;
}

export function deleteBlogDraft(id: string): BlogArticleDraft {
  const remaining = blogDraftsStore.get().filter((item) => item.id !== id);
  const nextList = remaining.length > 0 ? remaining : [createEmptyDraft()];
  const nextActive = nextList[0];

  blogDraftsStore.set(nextList);
  activeBlogDraftIdStore.set(nextActive.id);
  persistDrafts(nextList, nextActive.id);

  return nextActive;
}

export function computeArticleMetrics(draft: BlogArticleDraft): BlogArticleMetrics {
  const combinedText = [
    draft.title,
    draft.excerpt,
    ...draft.sections.map((section) => `${section.heading} ${section.body}`),
  ]
    .join(' ')
    .trim();

  const words = combinedText ? combinedText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const readingMinutes = wordCount === 0 ? 0 : Math.max(1, Math.ceil(wordCount / 220));
  const normalizedText = combinedText.toLowerCase();

  const keywordMatches = draft.keywords.filter((kw) => {
    const clean = kw.trim().toLowerCase();
    return clean.length > 0 && normalizedText.includes(clean);
  }).length;

  return {
    wordCount,
    readingMinutes,
    headingCount: draft.sections.length,
    metaTitleLength: (draft.metaTitle || draft.title).trim().length,
    metaDescriptionLength: (draft.metaDescription || draft.excerpt).trim().length,
    keywordMatches,
  };
}

export function compileDraftToMarkdown(draft: BlogArticleDraft): string {
  const frontmatterLines = [
    '---',
    `title: ${JSON.stringify(draft.title)}`,
    `slug: ${JSON.stringify(draft.slug)}`,
    `author: ${JSON.stringify(draft.author || 'NovaBuilder Editorial')}`,
    `category: ${JSON.stringify(draft.category || 'Guides')}`,
    `language: ${JSON.stringify(draft.language || 'English')}`,
    `coverImage: ${JSON.stringify(sanitizeCoverImageUrl(draft.coverImage) || getDefaultCoverImage(draft.slug))}`,
    `metaTitle: ${JSON.stringify(draft.metaTitle || draft.title)}`,
    `metaDescription: ${JSON.stringify(draft.metaDescription || draft.excerpt)}`,
    `excerpt: ${JSON.stringify(draft.excerpt)}`,
    `keywords: ${JSON.stringify(draft.keywords)}`,
    '---',
    '',
  ];

  const bodyLines: string[] = [`# ${draft.title}`, ''];

  if (draft.excerpt.trim()) {
    bodyLines.push(draft.excerpt.trim(), '');
  }

  for (const section of draft.sections) {
    if (section.heading.trim()) {
      const headingLevel = section.level || 'h2';

      const hashes =
        headingLevel === 'h1' ? '#' : headingLevel === 'h3' ? '###' : headingLevel === 'h4' ? '####' : '##';
      bodyLines.push(`${hashes} ${section.heading.trim()}`, '');
    }

    if (section.imageUrl && section.imageUrl.trim()) {
      bodyLines.push(`![${section.imageCaption || section.heading}](${section.imageUrl.trim()})`, '');
    }

    if (section.body.trim()) {
      bodyLines.push(section.body.trim(), '');
    }
  }

  return [...frontmatterLines, ...bodyLines].join('\n').trim() + '\n';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMarkdownParagraphsToHtml(body: string): string {
  const blocks = body
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  return blocks
    .map((block) => {
      const lines = block.split('\n').map((line) => line.trim());

      if (lines.every((line) => /^[-*]\s+/.test(line))) {
        const items = lines.map((line) => `<li>${escapeHtml(line.replace(/^[-*]\s+/, ''))}</li>`).join('');
        return `<ul>${items}</ul>`;
      }

      if (lines.every((line) => /^###\s+/.test(line) || !line.startsWith('#'))) {
        return lines
          .map((line) =>
            line.startsWith('### ') ? `<h3>${escapeHtml(line.slice(4))}</h3>` : `<p>${escapeHtml(line)}</p>`,
          )
          .join('\n');
      }

      return `<p>${escapeHtml(block)}</p>`;
    })
    .join('\n');
}

export function compileDraftToHtml(draft: BlogArticleDraft): string {
  const coverUrl = sanitizeCoverImageUrl(draft.coverImage) || getDefaultCoverImage(draft.slug);
  const rtl = isRtlLanguage(draft.language);
  const jsonLd = compileDraftToJsonLd(draft);

  const sectionsHtml = draft.sections
    .map((section: BlogSection) => {
      const tag = section.level || 'h2';

      const imageMarkup = section.imageUrl
        ? `\n  <figure>\n    <img src="${escapeHtml(section.imageUrl)}" alt="${escapeHtml(section.heading)}" referrerpolicy="no-referrer" />${section.imageCaption ? `\n    <figcaption>${escapeHtml(section.imageCaption)}</figcaption>` : ''}\n  </figure>`
        : '';

      return `<section ${rtl ? 'dir="rtl"' : ''}>
  <${tag}>${escapeHtml(section.heading)}</${tag}>${imageMarkup}
  ${renderMarkdownParagraphsToHtml(section.body)}
</section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(draft.language)}" ${rtl ? 'dir="rtl"' : ''}>
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(draft.metaTitle || draft.title)}</title>
  <meta name="description" content="${escapeHtml(draft.metaDescription || draft.excerpt)}">
  ${jsonLd}
</head>
<body ${rtl ? 'dir="rtl"' : ''}>
<article data-slug="${escapeHtml(draft.slug)}" lang="${escapeHtml(draft.language)}" ${rtl ? 'dir="rtl"' : ''}>
  <header>
    <p>${escapeHtml(draft.category)} · ${escapeHtml(draft.author)}</p>
    <h1>${escapeHtml(draft.title)}</h1>
    ${draft.excerpt ? `<p>${escapeHtml(draft.excerpt)}</p>` : ''}
    <img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(draft.title)}" referrerpolicy="no-referrer" />
  </header>
  ${sectionsHtml}
</article>
</body>
</html>
`;
}
