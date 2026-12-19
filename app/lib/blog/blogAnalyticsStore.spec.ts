import { beforeEach, describe, expect, it } from 'vitest';
import {
  blogAnalyticsStore,
  buildBlogAnalyticsCsv,
  buildBlogDashboardSummary,
  formatDuration,
  getTodayIsoDate,
  importBlogAnalyticsCsv,
  matchBloggerPostsToDrafts,
  parseCsvRows,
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

  it('parses RFC-4180 CSV rows with BOM, quoted commas, and escaped quotes', () => {
    const rows = parseCsvRows('\uFEFFArticle,Notes\r\n"Edge, ""Fast"" Caching","Line 1\nLine 2"\r\n\r\n');
    expect(rows).toEqual([
      ['Article', 'Notes'],
      ['Edge, "Fast" Caching', 'Line 1\nLine 2'],
    ]);
  });

  it('imports NovaBuilder exported CSV and Google Search Console CSV rows', () => {
    const draft = createEmptyDraft({
      id: 'article-csv-1',
      title: 'Serverless SEO Guide',
      slug: 'serverless-seo-guide',
      keywords: ['serverless seo'],
      publishedToBlogger: {
        blogId: 'blog-1',
        postId: 'post-99',
        url: 'https://example.blogspot.com/2026/12/serverless-seo-guide.html',
        status: 'LIVE',
        publishedAt: '2026-12-10T00:00:00.000Z',
      },
    });

    const novaCsv = [
      'Section,Article,Slug,Views,Avg Read Time,Keyword,SERP Rank,Previous Rank,Last Checked',
      'Article Performance,Serverless SEO Guide,serverless-seo-guide,420,3m 15s,,,,2026-12-15',
      'Keyword Ranking,Serverless SEO Guide,serverless-seo-guide,,,serverless seo,4,11,2026-12-15',
    ].join('\n');

    const res1 = importBlogAnalyticsCsv(novaCsv, [draft]);
    expect(res1.importedSnapshots).toBe(1);
    expect(res1.importedKeywords).toBe(1);
    expect(res1.skippedRows).toBe(0);

    const gscCsv = [
      'Query,Page,Clicks,Position,Date',
      'edge seo,https://example.blogspot.com/2026/12/serverless-seo-guide.html,25,7.4,2026-12-16',
    ].join('\n');

    const res2 = importBlogAnalyticsCsv(gscCsv, [draft]);
    expect(res2.importedSnapshots).toBe(1);
    expect(res2.importedKeywords).toBe(1);

    const summary = buildBlogDashboardSummary([draft], blogAnalyticsStore.get(), '30d');
    expect(summary.totalViews).toBe(445);
    expect(summary.keywordRows.find((k) => k.keyword === 'serverless seo')?.position).toBe(4);
    expect(summary.keywordRows.find((k) => k.keyword === 'serverless seo')?.previousPosition).toBe(11);
    expect(summary.keywordRows.find((k) => k.keyword === 'edge seo')?.position).toBe(7);

    const invalid = importBlogAnalyticsCsv('Foo,Bar\n1,2', [draft]);
    expect(invalid.importedSnapshots).toBe(0);
    expect(invalid.importedKeywords).toBe(0);
    expect(invalid.warnings[0]).toMatch(/Unrecognized CSV columns/i);
  });

  it('matches synced Blogger posts to drafts by postId, URL, or title', () => {
    const byIdDraft = createEmptyDraft({
      id: 'd-id',
      title: 'Different Title',
      publishedToBlogger: {
        blogId: '1',
        postId: 'p-1',
        url: 'https://a.blogspot.com/one',
        status: 'LIVE',
        publishedAt: '2026-12-01T00:00:00.000Z',
      },
    });
    const byUrlDraft = createEmptyDraft({
      id: 'd-url',
      title: 'Another Title',
      publishedToBlogger: {
        blogId: '1',
        postId: 'old-id',
        url: 'https://a.blogspot.com/two',
        status: 'LIVE',
        publishedAt: '2026-12-01T00:00:00.000Z',
      },
    });

    const byTitleDraft = createEmptyDraft({ id: 'd-title', title: 'Exact Title Match' });

    const matches = matchBloggerPostsToDrafts(
      [
        { id: 'p-1', title: 'Post One', url: 'https://other.example/1', status: 'LIVE', labels: [], repliesCount: 3 },
        {
          id: 'p-2',
          title: 'Post Two',
          url: 'https://a.blogspot.com/two',
          status: 'LIVE',
          labels: [],
          repliesCount: 0,
        },
        {
          id: 'p-3',
          title: 'exact title match',
          url: 'https://a.blogspot.com/3',
          status: 'DRAFT',
          labels: [],
          repliesCount: 1,
        },
        {
          id: 'p-4',
          title: 'Unmatched Post',
          url: 'https://a.blogspot.com/4',
          status: 'LIVE',
          labels: [],
          repliesCount: 0,
        },
      ],
      [byIdDraft, byUrlDraft, byTitleDraft],
    );

    expect(matches.map((m) => m.matchedDraftId)).toEqual(['d-id', 'd-url', 'd-title', null]);
  });
});
