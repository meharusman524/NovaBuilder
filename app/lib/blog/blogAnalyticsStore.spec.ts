import { beforeEach, describe, expect, it } from 'vitest';
import {
  blogAnalyticsStore,
  buildBlogAnalyticsCsv,
  buildBlogDashboardSummary,
  formatDuration,
  getTodayIsoDate,
  recordArticleAnalyticsSnapshot,
  removeKeywordRanking,
  resetBlogAnalytics,
  seedSampleBlogAnalytics,
  upsertKeywordRanking,
} from '~/lib/blog/blogAnalyticsStore';
import { createEmptyDraft } from '~/lib/blog/blogDraftStore';

describe('Blog Studio analytics store', () => {
  beforeEach(() => {
    resetBlogAnalytics();
  });

  it('records daily views and weighted average reading time snapshots', () => {
    const today = getTodayIsoDate();

    const draft = createEmptyDraft({
      id: 'article-1',
      title: 'Edge Caching Architecture',
      slug: 'edge-caching-architecture',
      keywords: ['edge caching', 'cloudflare workers'],
      sections: [
        {
          id: 's1',
          heading: 'Overview',
          body: 'Edge caching improves latency across global regions. '.repeat(45),
          kind: 'standard',
        },
      ],
    });

    recordArticleAnalyticsSnapshot({
      articleId: draft.id,
      date: today,
      views: 100,
      avgReadSeconds: 180,
      mode: 'add',
    });

    recordArticleAnalyticsSnapshot({
      articleId: draft.id,
      date: today,
      views: 100,
      avgReadSeconds: 240,
      mode: 'add',
    });

    const summary = buildBlogDashboardSummary([draft], blogAnalyticsStore.get(), '30d');
    expect(summary.hasRecordedData).toBe(true);
    expect(summary.totalViews).toBe(200);
    expect(summary.avgReadSeconds).toBe(210);
    expect(formatDuration(summary.avgReadSeconds)).toBe('3m 30s');
    expect(summary.articleRows[0]?.completionPct).toBeGreaterThan(0);
    expect(summary.dailyTrend).toHaveLength(1);
    expect(summary.dailyTrend[0]?.views).toBe(200);
  });

  it('tracks keyword rankings, computes position deltas, and supports removal', () => {
    const draft = createEmptyDraft({
      id: 'article-2',
      title: 'Local-First React Sync',
      slug: 'local-first-react-sync',
      keywords: ['local-first react'],
    });

    upsertKeywordRanking({
      articleId: draft.id,
      keyword: 'local-first react',
      position: 14,
    });

    upsertKeywordRanking({
      articleId: draft.id,
      keyword: 'local-first react',
      position: 6,
    });

    const summary = buildBlogDashboardSummary([draft], blogAnalyticsStore.get(), '30d');
    expect(summary.trackedKeywordsCount).toBe(1);
    expect(summary.top10KeywordsCount).toBe(1);
    expect(summary.avgRankPosition).toBe(6);

    const row = summary.keywordRows[0];
    expect(row?.position).toBe(6);
    expect(row?.previousPosition).toBe(14);
    expect(row?.rankDelta).toBe(8);

    removeKeywordRanking(draft.id, 'local-first react');

    const afterRemove = buildBlogDashboardSummary([draft], blogAnalyticsStore.get(), '30d');
    expect(afterRemove.keywordRows[0]?.position).toBeNull();
  });

  it('seeds sample analytics and exports clean CSV output', () => {
    const draft = createEmptyDraft({
      id: 'article-3',
      title: 'AI Blog Studio Guide',
      slug: 'ai-blog-studio-guide',
      keywords: ['ai blog studio', 'seo scoring'],
      publishedToBlogger: {
        blogId: '123',
        postId: '456',
        url: 'https://example.blogspot.com/ai-blog-studio',
        status: 'LIVE',
        publishedAt: '2026-12-10T00:00:00.000Z',
      },
    });

    seedSampleBlogAnalytics([draft]);

    const summary7d = buildBlogDashboardSummary([draft], blogAnalyticsStore.get(), '7d');
    const summary30d = buildBlogDashboardSummary([draft], blogAnalyticsStore.get(), '30d');

    expect(summary7d.dailyTrend).toHaveLength(7);
    expect(summary30d.dailyTrend).toHaveLength(14);
    expect(summary30d.totalViews).toBeGreaterThan(summary7d.totalViews);
    expect(summary30d.publishedArticlesCount).toBe(1);

    const csv = buildBlogAnalyticsCsv(summary30d);
    expect(csv).toContain('Article Performance');
    expect(csv).toContain('Keyword Ranking');
    expect(csv).toContain('AI Blog Studio Guide');
    expect(csv).toContain('ai blog studio');
  });
});
