import { describe, expect, it } from 'vitest';
import { createEmptyDraft } from '~/lib/blog/blogDraftStore';
import { compileDraftToBloggerAtom, compileDraftToExternalPostHtml } from '~/lib/blog/blogExternalPublish';
import {
  BLOGGER_LAYOUT_PRESETS,
  BLOGGER_POST_TEMPLATES,
  buildDraftPatchFromTemplate,
  compileBloggerLayoutPreviewDocument,
  getBlogPostTemplateById,
  renderBloggerPostLayoutHtml,
} from '~/lib/blog/blogPostTemplates';
import type { BloggerLayoutId } from '~/types/blog';

describe('Built-in professional blog post templates & Blogger layouts', () => {
  it('provides 6 complete built-in blog templates spanning tutorials, reviews, comparisons, case studies, listicles, and launches', () => {
    expect(BLOGGER_POST_TEMPLATES.length).toBe(6);

    for (const template of BLOGGER_POST_TEMPLATES) {
      expect(template.id).toBeTruthy();
      expect(template.name).toBeTruthy();
      expect(template.sections.length).toBeGreaterThanOrEqual(5);
      expect(template.sections.some((s) => s.kind === 'takeaways')).toBe(true);
      expect(template.sections.some((s) => s.kind === 'faq')).toBe(true);
      expect(template.defaultKeywords.length).toBeGreaterThanOrEqual(3);
      expect(BLOGGER_LAYOUT_PRESETS.some((preset) => preset.id === template.recommendedLayout)).toBe(true);
    }
  });

  it('builds a draft patch from a template both with and without keeping custom user topic', () => {
    const template = getBlogPostTemplateById('product-review');
    expect(template).toBeDefined();

    const baseDraft = createEmptyDraft({
      topic: 'NovaDesk Pro Standing Desk',
      language: 'English',
      author: 'Usman',
    });

    const adaptedPatch = buildDraftPatchFromTemplate(template!, baseDraft, {
      keepTopic: true,
      applyRecommendedLayout: true,
    });

    expect(adaptedPatch.templateId).toBe('product-review');
    expect(adaptedPatch.bloggerLayout).toBe('product-review');
    expect(adaptedPatch.title).toContain('NovaDesk Pro Standing Desk');
    expect(adaptedPatch.slug).toContain('novadesk-pro-standing-desk');
    expect(adaptedPatch.sections?.length).toBe(template!.sections.length);
    expect(adaptedPatch.sections?.[0]?.body).toContain('NovaDesk Pro Standing Desk');
    expect(adaptedPatch.keywords).toContain('novadesk pro standing desk');

    const starterPatch = buildDraftPatchFromTemplate(template!, baseDraft, {
      keepTopic: false,
      applyRecommendedLayout: false,
    });
    expect(starterPatch.title).toBe(template!.defaultTitle);
    expect(starterPatch.bloggerLayout).toBeUndefined();
  });

  it('renders distinct Blogger-safe inline HTML across all 6 pre-designed layouts with XSS & URL sanitization', () => {
    const layoutIds: BloggerLayoutId[] = BLOGGER_LAYOUT_PRESETS.map((p) => p.id);
    expect(layoutIds).toHaveLength(6);

    const draft = createEmptyDraft({
      title: 'Fast Local Publishing <script>alert(1)</script>',
      slug: 'fast-local-publishing',
      category: 'Tutorials',
      author: 'Usman',
      excerpt: 'Ship reliable posts with clean structure.',
      coverImage: 'javascript:alert(9)',
      language: 'Urdu',
      sections: [
        {
          id: 'step-1',
          heading: 'Prepare Your Workspace',
          body: '- Install dependencies\n- Configure settings',
          kind: 'standard',
          imageUrl: 'https://example.com/diagram.png',
          imageCaption: 'Setup flow diagram',
        },
        {
          id: 'take-1',
          heading: 'Key Takeaways',
          body: '- Automate verification\n- Keep exports portable',
          kind: 'takeaways',
        },
        {
          id: 'faq-1',
          heading: 'FAQ',
          body: '### Does this preserve my Blogger theme?\nYes, inline styling stays scoped to the post body.',
          kind: 'faq',
        },
      ],
    });

    for (const layoutId of layoutIds) {
      const html = renderBloggerPostLayoutHtml({ ...draft, bloggerLayout: layoutId }, layoutId, true);

      // No unescaped scripts, no unsafe javascript: URLs, no thick border-left bars
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('javascript:alert');
      expect(html).not.toContain('border-left: 4px');
      expect(html).not.toContain('border-left:4px');
      expect(html).toContain('https://example.com/diagram.png');
      expect(html).toContain('referrerpolicy="no-referrer"');

      if (layoutId !== 'standard') {
        expect(html).toContain(`data-blogger-layout="${layoutId}"`);
        expect(html).toContain('dir="rtl"');
      }

      if (layoutId === 'tutorial-guide') {
        expect(html).toContain('[01]');
        expect(html).toContain('&#10003;');
      }

      if (layoutId === 'product-review') {
        expect(html).toContain('Quick Verdict');
      }

      if (layoutId === 'comparison-brief') {
        expect(html).toContain('Comparison Brief');
      }

      if (layoutId === 'editorial-magazine') {
        expect(html).toContain('By Usman');
      }

      if (layoutId === 'newsletter-digest') {
        expect(html).toContain('Dispatch');
      }
    }

    // Export functions honor draft.bloggerLayout automatically
    const reviewDraft = { ...draft, bloggerLayout: 'product-review' as const };
    const exportedHtml = compileDraftToExternalPostHtml(reviewDraft, true);
    expect(exportedHtml).toContain('data-blogger-layout="product-review"');

    const atomXml = compileDraftToBloggerAtom(reviewDraft);
    expect(atomXml).toContain('data-blogger-layout=&quot;product-review&quot;');

    const previewDoc = compileBloggerLayoutPreviewDocument(reviewDraft, 'product-review', true);
    expect(previewDoc).toContain('<!DOCTYPE html>');
    expect(previewDoc).toContain('dir="rtl"');
    expect(previewDoc).toContain('Quick Verdict');
  });
});
