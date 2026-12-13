import { describe, expect, it } from 'vitest';
import { createEmptyDraft } from '~/lib/blog/blogDraftStore';
import { analyzeBlogSeo } from '~/lib/blog/blogSeoAnalyzer';

describe('analyzeBlogSeo', () => {
  it('scores a complete, well-optimized article as Strong (>= 80) and computes accurate keyword density', () => {
    const fillerWords = Array.from({ length: 150 }, (_, idx) => `architecture performance latency metric${idx}`).join(
      ' ',
    );

    const draft = createEmptyDraft({
      title: 'Edge Caching Playbook for Fast Web Applications',
      slug: 'edge-caching-playbook-fast-web-apps',
      metaTitle: 'Edge Caching Playbook for Fast Web Apps (2026)',
      metaDescription:
        'Learn how edge caching improves web application speed, cuts origin latency, and boosts SEO reliability across distributed user regions.',
      excerpt: 'A practical engineering playbook showing how edge caching cuts latency and scales web traffic cleanly.',
      targetLength: 'short',
      keywords: ['edge caching', 'missing keyword'],
      sections: [
        {
          id: 's1',
          heading: 'Why Edge Caching Cuts Latency',
          body: `Modern teams deploy edge caching globally. ${fillerWords}`,
          kind: 'standard',
        },
        {
          id: 's2',
          heading: 'Cache Invalidation Strategies',
          body: `Configure surrogate keys alongside edge caching rules. ${fillerWords}`,
          kind: 'standard',
        },
        {
          id: 's3',
          heading: 'Measuring Real Cache Hit Ratios',
          body: `Track origin offload metrics to verify edge caching efficiency across traffic spikes. ${fillerWords}`,
          kind: 'standard',
        },
      ],
    });

    const result = analyzeBlogSeo(draft);

    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(result.maxScore).toBe(100);
    expect(result.grade).toBe('Strong');
    expect(result.totalWords).toBeGreaterThanOrEqual(450);

    const primaryKw = result.keywordStats.find((k) => k.keyword === 'edge caching');
    expect(primaryKw).toBeDefined();
    expect(primaryKw?.inTitle).toBe(true);
    expect(primaryKw?.inSlug).toBe(true);
    expect(primaryKw?.inMetaDescription).toBe(true);
    expect(primaryKw?.inHeadings).toBe(true);
    expect(primaryKw?.occurrences).toBeGreaterThan(3);

    const missingKw = result.keywordStats.find((k) => k.keyword === 'missing keyword');
    expect(missingKw?.occurrences).toBe(0);
    expect(missingKw?.status).toBe('missing');

    expect(result.topTerms.length).toBeGreaterThan(0);
    expect(result.topTerms.some((t) => t.term.includes('edge caching'))).toBe(true);
  });

  it('flags keyword stuffing (> 2.5% density) and scores empty drafts as Needs Work', () => {
    const emptyDraft = createEmptyDraft({
      title: '',
      slug: '',
      metaTitle: '',
      metaDescription: '',
      excerpt: '',
      keywords: [],
      sections: [],
    });

    const emptyAudit = analyzeBlogSeo(emptyDraft);
    expect(emptyAudit.score).toBeLessThan(50);
    expect(emptyAudit.grade).toBe('Needs Work');
    expect(emptyAudit.failedCount).toBeGreaterThan(0);

    const stuffedDraft = createEmptyDraft({
      title: 'Turbo Widget',
      slug: 'turbo-widget',
      keywords: ['turbo'],
      sections: [
        {
          id: 's1',
          heading: 'Turbo Widget Overview',
          body: 'turbo turbo turbo turbo turbo turbo turbo turbo turbo turbo widget guide.',
          kind: 'standard',
        },
      ],
    });

    const stuffedAudit = analyzeBlogSeo(stuffedDraft);
    expect(stuffedAudit.keywordStats[0]?.status).toBe('high');
    expect(stuffedAudit.keywordStats[0]?.densityPct).toBeGreaterThan(2.5);
  });
});
