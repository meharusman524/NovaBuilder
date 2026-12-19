import { getDefaultCoverImage, slugifyTitle } from '~/lib/blog/blogDraftStore';
import type { BlogArticleDraft, BlogSection } from '~/types/blog';

export interface WordPressPublishParams {
  siteUrl: string;
  username: string;
  applicationPassword: string;
  status: 'draft' | 'publish';
}

export interface WordPressPublishResult {
  id: number;
  link: string;
  status: string;
  title: string;
}

export interface BloggerPublishParams {
  blogId: string;
  postId?: string;
  accessToken?: string;
  apiKey?: string;
  isDraft: boolean;
  scheduledAt?: string;
  labels?: string[];
  includeCoverImage?: boolean;
}

export interface BloggerPublishResult {
  id: string;
  url: string;
  status: string;
  title: string;
  updatedExisting?: boolean;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCdata(value: string): string {
  return value.replace(/]]>/g, ']]]]><![CDATA[>');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toSafeHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();

  if (!trimmed) {
    return '';
  }

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Reject relative or invalid URLs for external embeds
  }

  return '';
}

function renderInlineMarkdown(text: string): string {
  let escaped = escapeHtml(text);
  escaped = escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  escaped = escaped.replace(/\*(.+?)\*/g, '<em>$1</em>');
  escaped = escaped.replace(/`([^`]+)`/g, '<code>$1</code>');

  return escaped;
}

function renderSectionBodyHtml(body: string): string {
  const blocks = body
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  return blocks
    .map((block) => {
      const lines = block.split('\n').map((line) => line.trim());

      if (lines.every((line) => /^[-*]\s+/.test(line))) {
        const items = lines
          .map((line) => `  <li>${renderInlineMarkdown(line.replace(/^[-*]\s+/, ''))}</li>`)
          .join('\n');
        return `<ul>\n${items}\n</ul>`;
      }

      return lines
        .map((line) => {
          if (line.startsWith('### ')) {
            return `<h3>${renderInlineMarkdown(line.slice(4))}</h3>`;
          }

          if (/^[-*]\s+/.test(line)) {
            return `<p>• ${renderInlineMarkdown(line.replace(/^[-*]\s+/, ''))}</p>`;
          }

          return `<p>${renderInlineMarkdown(line)}</p>`;
        })
        .join('\n');
    })
    .join('\n');
}

/**
 * Generates clean, theme-friendly HTML suitable for pasting into Blogger's
 * HTML View editor or submitting via WordPress REST API / Blogger API v3.
 */
export function compileDraftToExternalPostHtml(draft: BlogArticleDraft, includeCoverImage = true): string {
  const safeCover = toSafeHttpUrl(draft.coverImage || getDefaultCoverImage(draft.slug));
  const parts: string[] = [];

  if (includeCoverImage && safeCover) {
    parts.push(
      `<p><img src="${escapeHtml(safeCover)}" alt="${escapeHtml(draft.title)}" style="max-width:100%;height:auto;border-radius:8px;" /></p>`,
    );
  }

  if (draft.excerpt.trim()) {
    parts.push(`<p><em>${renderInlineMarkdown(draft.excerpt.trim())}</em></p>`);
  }

  draft.sections.forEach((section: BlogSection) => {
    if (section.heading.trim()) {
      parts.push(`<h2>${renderInlineMarkdown(section.heading.trim())}</h2>`);
    }

    const safeSectionImage = section.imageUrl ? toSafeHttpUrl(section.imageUrl) : '';

    if (safeSectionImage) {
      const altText = section.imageCaption?.trim() || section.heading.trim() || draft.title || 'Article illustration';

      const captionHtml = section.imageCaption?.trim()
        ? `<figcaption style="font-size:0.875em;color:#64748b;margin-top:6px;">${escapeHtml(section.imageCaption.trim())}</figcaption>`
        : '';

      parts.push(
        `<figure style="margin:18px 0;"><img src="${escapeHtml(safeSectionImage)}" alt="${escapeHtml(altText)}" style="max-width:100%;height:auto;border-radius:8px;display:block;" />${captionHtml}</figure>`,
      );
    }

    if (section.body.trim()) {
      parts.push(renderSectionBodyHtml(section.body));
    }
  });

  return parts.join('\n\n') + '\n';
}

/**
 * Generates a WordPress WXR 1.2 XML file importable via:
 * WordPress Admin -> Tools -> Import -> WordPress.
 */
export function compileDraftToWordPressWxr(draft: BlogArticleDraft): string {
  const now = new Date();
  const rfcDate = now.toUTCString();
  const wpDate = now.toISOString().replace('T', ' ').slice(0, 19);
  const slug = slugifyTitle(draft.slug || draft.title);
  const category = draft.category.trim() || 'Guides';
  const categorySlug = slugifyTitle(category);
  const author = draft.author.trim() || 'NovaBuilder Editorial';
  const authorLogin = slugifyTitle(author).replace(/-/g, '_');
  const htmlContent = compileDraftToExternalPostHtml(draft, true);

  const tagNodes = draft.keywords
    .map((kw) => kw.trim())
    .filter(Boolean)
    .map((kw) => {
      const tagSlug = slugifyTitle(kw);
      return `      <category domain="post_tag" nicename="${escapeXml(tagSlug)}"><![CDATA[${escapeCdata(kw)}]]></category>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0"
  xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/"
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:wfw="http://wellformedweb.org/CommentAPI/"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  xmlns:wp="http://wordpress.org/export/1.2/"
>
  <channel>
    <title>${escapeXml(draft.title || 'NovaBuilder Blog Export')}</title>
    <pubDate>${escapeXml(rfcDate)}</pubDate>
    <language>${escapeXml(draft.language || 'en')}</language>
    <wp:wxr_version>1.2</wp:wxr_version>
    <wp:author>
      <wp:author_id>1</wp:author_id>
      <wp:author_login><![CDATA[${escapeCdata(authorLogin)}]]></wp:author_login>
      <wp:author_display_name><![CDATA[${escapeCdata(author)}]]></wp:author_display_name>
    </wp:author>
    <item>
      <title><![CDATA[${escapeCdata(draft.title || 'Untitled Article')}]]></title>
      <pubDate>${escapeXml(rfcDate)}</pubDate>
      <dc:creator><![CDATA[${escapeCdata(authorLogin)}]]></dc:creator>
      <description>${escapeXml(draft.metaDescription || draft.excerpt || '')}</description>
      <content:encoded><![CDATA[${escapeCdata(htmlContent)}]]></content:encoded>
      <excerpt:encoded><![CDATA[${escapeCdata(draft.excerpt || draft.metaDescription || '')}]]></excerpt:encoded>
      <wp:post_id>1</wp:post_id>
      <wp:post_date><![CDATA[${escapeCdata(wpDate)}]]></wp:post_date>
      <wp:post_date_gmt><![CDATA[${escapeCdata(wpDate)}]]></wp:post_date_gmt>
      <wp:comment_status><![CDATA[open]]></wp:comment_status>
      <wp:ping_status><![CDATA[open]]></wp:ping_status>
      <wp:post_name><![CDATA[${escapeCdata(slug)}]]></wp:post_name>
      <wp:status><![CDATA[draft]]></wp:status>
      <wp:post_parent>0</wp:post_parent>
      <wp:menu_order>0</wp:menu_order>
      <wp:post_type><![CDATA[post]]></wp:post_type>
      <category domain="category" nicename="${escapeXml(categorySlug)}"><![CDATA[${escapeCdata(category)}]]></category>
${tagNodes}
    </item>
  </channel>
</rss>
`;
}

/**
 * Generates a Blogger-compatible Atom 1.0 XML import file usable via:
 * Blogger Dashboard -> Settings -> Manage blog -> Import content.
 */
export function compileDraftToBloggerAtom(draft: BlogArticleDraft): string {
  const nowIso = new Date().toISOString();
  const slug = slugifyTitle(draft.slug || draft.title);
  const author = draft.author.trim() || 'NovaBuilder Editorial';
  const htmlContent = compileDraftToExternalPostHtml(draft, true);

  const labels = Array.from(new Set([draft.category, ...draft.keywords].map((l) => l.trim()).filter(Boolean)));

  const labelNodes = labels
    .map((label) => `    <category scheme="http://www.blogger.com/atom/ns#" term="${escapeXml(label)}" />`)
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:thr="http://purl.org/syndication/thread/1.0">
  <id>tag:blogger.com,1999:blog-novabuilder-export</id>
  <updated>${escapeXml(nowIso)}</updated>
  <title type="text">NovaBuilder Blog Export</title>
  <generator>NovaBuilder Blog Studio</generator>
  <entry>
    <id>tag:blogger.com,1999:blog-post-${escapeXml(slug)}</id>
    <published>${escapeXml(nowIso)}</published>
    <updated>${escapeXml(nowIso)}</updated>
    <category scheme="http://schemas.google.com/g/2005#kind" term="http://schemas.google.com/blogger/2008/kind#post" />
${labelNodes}
    <title type="text">${escapeXml(draft.title || 'Untitled Article')}</title>
    <content type="html">${escapeXml(htmlContent)}</content>
    <author>
      <name>${escapeXml(author)}</name>
    </author>
  </entry>
</feed>
`;
}

export async function publishDraftToWordPress(
  draft: BlogArticleDraft,
  params: WordPressPublishParams,
): Promise<WordPressPublishResult> {
  const response = await fetch('/api/blog/publish-wordpress', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      siteUrl: params.siteUrl.trim(),
      username: params.username.trim(),
      applicationPassword: params.applicationPassword,
      status: params.status,
      title: draft.title.trim() || 'Untitled Article',
      slug: slugifyTitle(draft.slug || draft.title),
      excerpt: draft.excerpt.trim() || draft.metaDescription.trim(),
      contentHtml: compileDraftToExternalPostHtml(draft, true),
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    id?: number;
    link?: string;
    status?: string;
    title?: string;
  };

  if (!response.ok || !data.id) {
    throw new Error(data.error || data.message || `WordPress publish failed (${response.status}).`);
  }

  return {
    id: data.id,
    link: data.link || params.siteUrl,
    status: data.status || params.status,
    title: data.title || draft.title,
  };
}

export async function publishDraftToBlogger(
  draft: BlogArticleDraft,
  params: BloggerPublishParams,
): Promise<BloggerPublishResult> {
  const sourceLabels = params.labels && params.labels.length > 0 ? params.labels : [draft.category, ...draft.keywords];

  const labels = Array.from(new Set(sourceLabels.map((item) => item.trim()).filter(Boolean)));
  const includeCover = params.includeCoverImage !== false;

  const response = await fetch('/api/blog/publish-blogger', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      blogId: params.blogId.trim(),
      postId: params.postId?.trim() || undefined,
      accessToken: params.accessToken?.trim() || undefined,
      apiKey: params.apiKey?.trim() || undefined,
      isDraft: params.isDraft,
      scheduledAt: !params.isDraft && params.scheduledAt ? params.scheduledAt : undefined,
      title: draft.title.trim() || 'Untitled Article',
      contentHtml: compileDraftToExternalPostHtml(draft, includeCover),
      labels,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    id?: string;
    url?: string;
    status?: string;
    title?: string;
    updatedExisting?: boolean;
  };

  if (!response.ok || !data.id) {
    throw new Error(data.error || data.message || `Blogger publish failed (${response.status}).`);
  }

  return {
    id: data.id,
    url: data.url || `https://www.blogger.com/blog/posts/${encodeURIComponent(params.blogId.trim())}`,
    status: data.status || (params.isDraft ? 'DRAFT' : 'LIVE'),
    title: data.title || draft.title,
    updatedExisting: data.updatedExisting,
  };
}
