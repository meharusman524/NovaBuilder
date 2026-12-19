import { atom } from 'nanostores';
import { computeArticleMetrics } from '~/lib/blog/blogDraftStore';
import { analyzeBlogSeo, type KeywordDensityStatus } from '~/lib/blog/blogSeoAnalyzer';
import type {
  BlogAnalyticsRange,
  BlogArticleAnalyticsRecord,
  BlogArticleDraft,
  BlogCsvImportResult,
  BlogDailyViewPoint,
  BloggerSyncedPostSummary,
  BlogKeywordRanking,
} from '~/types/blog';

const ANALYTICS_STORAGE_KEY = 'novabuilder_blog_analytics_v1';

export type BlogAnalyticsMap = Record<string, BlogArticleAnalyticsRecord>;

export const blogAnalyticsStore = atom<BlogAnalyticsMap>({});

let analyticsInitialized = false;

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const base = new Date(`${isoDate}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + deltaDays);

  return base.toISOString().slice(0, 10);
}

function normalizeIsoDate(raw?: string): string {
  const trimmed = (raw || '').trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  return getTodayIsoDate();
}

function persistAnalytics(map: BlogAnalyticsMap): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(ANALYTICS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

function sanitizeDailyPoint(point: Partial<BlogDailyViewPoint>): BlogDailyViewPoint | null {
  if (!point || typeof point.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(point.date)) {
    return null;
  }

  const views =
    typeof point.views === 'number' && Number.isFinite(point.views) ? Math.max(0, Math.round(point.views)) : 0;
  const avgReadSeconds =
    typeof point.avgReadSeconds === 'number' && Number.isFinite(point.avgReadSeconds)
      ? Math.max(0, Math.round(point.avgReadSeconds))
      : 0;

  return {
    date: point.date,
    views,
    avgReadSeconds,
  };
}

function sanitizeKeywordRanking(item: Partial<BlogKeywordRanking>): BlogKeywordRanking | null {
  const keyword = typeof item?.keyword === 'string' ? item.keyword.trim() : '';

  if (!keyword) {
    return null;
  }

  const position =
    typeof item.position === 'number' && Number.isFinite(item.position) && item.position >= 1
      ? Math.min(100, Math.round(item.position))
      : null;

  const previousPosition =
    typeof item.previousPosition === 'number' && Number.isFinite(item.previousPosition) && item.previousPosition >= 1
      ? Math.min(100, Math.round(item.previousPosition))
      : null;

  return {
    keyword,
    position,
    previousPosition,
    targetUrl: typeof item.targetUrl === 'string' ? item.targetUrl.trim() || undefined : undefined,
    lastChecked: normalizeIsoDate(item.lastChecked),
  };
}

function recalculateRecordTotals(record: BlogArticleAnalyticsRecord): BlogArticleAnalyticsRecord {
  const sortedHistory = [...record.dailyHistory].sort((a, b) => a.date.localeCompare(b.date)).slice(-180);

  if (sortedHistory.length === 0) {
    return {
      ...record,
      dailyHistory: [],
      totalViews: Math.max(0, Math.round(record.totalViews)),
      avgReadSeconds: Math.max(0, Math.round(record.avgReadSeconds)),
    };
  }

  const totalViews = sortedHistory.reduce((sum, pt) => sum + pt.views, 0);
  const weightedReadSeconds = sortedHistory.reduce((sum, pt) => sum + pt.avgReadSeconds * Math.max(1, pt.views), 0);
  const totalWeight = sortedHistory.reduce((sum, pt) => sum + Math.max(1, pt.views), 0);
  const avgReadSeconds = totalWeight > 0 ? Math.round(weightedReadSeconds / totalWeight) : 0;

  return {
    ...record,
    dailyHistory: sortedHistory,
    totalViews,
    avgReadSeconds,
  };
}

function createEmptyRecord(articleId: string): BlogArticleAnalyticsRecord {
  return {
    articleId,
    totalViews: 0,
    avgReadSeconds: 0,
    dailyHistory: [],
    keywordRankings: [],
    updatedAt: new Date().toISOString(),
  };
}

export function initBlogAnalytics(): BlogAnalyticsMap {
  if (analyticsInitialized) {
    return blogAnalyticsStore.get();
  }

  analyticsInitialized = true;

  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(ANALYTICS_STORAGE_KEY);

      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, Partial<BlogArticleAnalyticsRecord>>;

        if (parsed && typeof parsed === 'object') {
          const normalized: BlogAnalyticsMap = {};

          for (const [articleId, entry] of Object.entries(parsed)) {
            if (!articleId || !entry || typeof entry !== 'object') {
              continue;
            }

            const dailyHistory = Array.isArray(entry.dailyHistory)
              ? entry.dailyHistory.map(sanitizeDailyPoint).filter((x): x is BlogDailyViewPoint => Boolean(x))
              : [];

            const keywordRankings = Array.isArray(entry.keywordRankings)
              ? entry.keywordRankings.map(sanitizeKeywordRanking).filter((x): x is BlogKeywordRanking => Boolean(x))
              : [];

            normalized[articleId] = recalculateRecordTotals({
              articleId,
              totalViews: typeof entry.totalViews === 'number' ? Math.max(0, Math.round(entry.totalViews)) : 0,
              avgReadSeconds:
                typeof entry.avgReadSeconds === 'number' ? Math.max(0, Math.round(entry.avgReadSeconds)) : 0,
              dailyHistory,
              keywordRankings,
              updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
            });
          }

          blogAnalyticsStore.set(normalized);

          return normalized;
        }
      }
    } catch {
      // Fall back to empty analytics store
    }
  }

  blogAnalyticsStore.set({});

  return {};
}

export function resetBlogAnalytics(): void {
  analyticsInitialized = true;
  blogAnalyticsStore.set({});
  persistAnalytics({});
}

export function recordArticleAnalyticsSnapshot(params: {
  articleId: string;
  date?: string;
  views: number;
  avgReadSeconds: number;
  mode?: 'add' | 'set';
}): BlogArticleAnalyticsRecord {
  initBlogAnalytics();

  const cleanDate = normalizeIsoDate(params.date);
  const viewsValue = Math.max(0, Math.round(params.views));
  const readSecondsValue = Math.max(0, Math.round(params.avgReadSeconds));
  const mode = params.mode || 'add';

  const currentMap = blogAnalyticsStore.get();
  const existing = currentMap[params.articleId] || createEmptyRecord(params.articleId);

  const existingDay = existing.dailyHistory.find((item) => item.date === cleanDate);

  let nextHistory: BlogDailyViewPoint[];

  if (existingDay) {
    nextHistory = existing.dailyHistory.map((item) => {
      if (item.date !== cleanDate) {
        return item;
      }

      if (mode === 'set') {
        return {
          date: cleanDate,
          views: viewsValue,
          avgReadSeconds: readSecondsValue,
        };
      }

      const combinedViews = item.views + viewsValue;

      const weightedRead =
        combinedViews > 0
          ? Math.round((item.avgReadSeconds * item.views + readSecondsValue * viewsValue) / combinedViews)
          : readSecondsValue;

      return {
        date: cleanDate,
        views: combinedViews,
        avgReadSeconds: weightedRead,
      };
    });
  } else {
    nextHistory = [
      ...existing.dailyHistory,
      {
        date: cleanDate,
        views: viewsValue,
        avgReadSeconds: readSecondsValue,
      },
    ];
  }

  const nextRecord = recalculateRecordTotals({
    ...existing,
    dailyHistory: nextHistory,
    updatedAt: new Date().toISOString(),
  });

  const nextMap: BlogAnalyticsMap = {
    ...currentMap,
    [params.articleId]: nextRecord,
  };

  blogAnalyticsStore.set(nextMap);
  persistAnalytics(nextMap);

  return nextRecord;
}

export function upsertKeywordRanking(params: {
  articleId: string;
  keyword: string;
  position: number | null;
  targetUrl?: string;
  checkedAt?: string;
}): BlogArticleAnalyticsRecord {
  initBlogAnalytics();

  const cleanKeyword = params.keyword.trim();

  if (!cleanKeyword) {
    return blogAnalyticsStore.get()[params.articleId] || createEmptyRecord(params.articleId);
  }

  const normalizedPos =
    typeof params.position === 'number' && Number.isFinite(params.position) && params.position >= 1
      ? Math.min(100, Math.round(params.position))
      : null;

  const cleanDate = normalizeIsoDate(params.checkedAt);
  const currentMap = blogAnalyticsStore.get();
  const existing = currentMap[params.articleId] || createEmptyRecord(params.articleId);

  const matchIndex = existing.keywordRankings.findIndex(
    (item) => item.keyword.toLowerCase() === cleanKeyword.toLowerCase(),
  );

  let nextRankings: BlogKeywordRanking[];

  if (matchIndex >= 0) {
    nextRankings = existing.keywordRankings.map((item, idx) => {
      if (idx !== matchIndex) {
        return item;
      }

      const prevPos = item.position !== null && item.position !== normalizedPos ? item.position : item.previousPosition;

      return {
        ...item,
        keyword: cleanKeyword,
        position: normalizedPos,
        previousPosition: prevPos,
        targetUrl: params.targetUrl?.trim() || item.targetUrl,
        lastChecked: cleanDate,
      };
    });
  } else {
    nextRankings = [
      ...existing.keywordRankings,
      {
        keyword: cleanKeyword,
        position: normalizedPos,
        previousPosition: null,
        targetUrl: params.targetUrl?.trim() || undefined,
        lastChecked: cleanDate,
      },
    ];
  }

  const nextRecord: BlogArticleAnalyticsRecord = {
    ...existing,
    keywordRankings: nextRankings,
    updatedAt: new Date().toISOString(),
  };

  const nextMap: BlogAnalyticsMap = {
    ...currentMap,
    [params.articleId]: nextRecord,
  };

  blogAnalyticsStore.set(nextMap);
  persistAnalytics(nextMap);

  return nextRecord;
}

export function removeKeywordRanking(articleId: string, keyword: string): void {
  initBlogAnalytics();

  const currentMap = blogAnalyticsStore.get();
  const existing = currentMap[articleId];

  if (!existing) {
    return;
  }

  const nextRecord: BlogArticleAnalyticsRecord = {
    ...existing,
    keywordRankings: existing.keywordRankings.filter(
      (item) => item.keyword.toLowerCase() !== keyword.trim().toLowerCase(),
    ),
    updatedAt: new Date().toISOString(),
  };

  const nextMap: BlogAnalyticsMap = {
    ...currentMap,
    [articleId]: nextRecord,
  };

  blogAnalyticsStore.set(nextMap);
  persistAnalytics(nextMap);
}

export interface DashboardDailyTrendPoint {
  date: string;
  label: string;
  views: number;
  avgReadSeconds: number;
}

export interface DashboardArticleRow {
  articleId: string;
  title: string;
  slug: string;
  category: string;
  language: string;
  status: 'Published' | 'Draft';
  publishedTarget?: string;
  wordCount: number;
  estReadMinutes: number;
  estReadSeconds: number;
  views: number;
  avgReadSeconds: number;
  completionPct: number;
  seoScore: number;
  seoGrade: 'Strong' | 'Fair' | 'Needs Work';
  trackedKeywordsCount: number;
  bestKeywordRank: number | null;
  updatedAt: string;
}

export interface DashboardKeywordRow {
  articleId: string;
  articleTitle: string;
  articleSlug: string;
  keyword: string;
  position: number | null;
  previousPosition: number | null;
  rankDelta: number | null; // Positive means moved UP (e.g. #8 -> #5 = +3)
  densityPct: number;
  densityStatus: KeywordDensityStatus;
  placements: string[];
  lastChecked: string;
  isFocusKeyword: boolean;
}

export interface BlogDashboardSummary {
  range: BlogAnalyticsRange;
  hasRecordedData: boolean;
  totalViews: number;
  viewsDeltaPct: number | null;
  avgReadSeconds: number;
  estReadSeconds: number;
  completionRatePct: number;
  trackedKeywordsCount: number;
  rankedKeywordsCount: number;
  top10KeywordsCount: number;
  avgRankPosition: number | null;
  avgSeoScore: number;
  publishedArticlesCount: number;
  totalArticlesCount: number;
  dailyTrend: DashboardDailyTrendPoint[];
  articleRows: DashboardArticleRow[];
  keywordRows: DashboardKeywordRow[];
}

function getRangeDays(range: BlogAnalyticsRange): number | null {
  if (range === '7d') {
    return 7;
  }

  if (range === '30d') {
    return 30;
  }

  if (range === '90d') {
    return 90;
  }

  return null;
}

function formatShortDateLabel(isoDate: string): string {
  const parts = isoDate.split('-');

  if (parts.length !== 3) {
    return isoDate;
  }

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Number.parseInt(parts[1], 10) - 1;
  const day = Number.parseInt(parts[2], 10);

  return `${monthNames[monthIdx] || parts[1]} ${day}`;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));

  if (safe === 0) {
    return '0s';
  }

  const mins = Math.floor(safe / 60);
  const secs = safe % 60;

  if (mins === 0) {
    return `${secs}s`;
  }

  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

export function formatCompactNumber(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }

  if (value >= 10_000) {
    return `${(value / 1_000).toFixed(1)}k`;
  }

  return value.toLocaleString('en-US');
}

export function getRankDelta(position: number | null, previousPosition: number | null): number | null {
  if (position === null || previousPosition === null) {
    return null;
  }

  return previousPosition - position;
}

export function buildBlogDashboardSummary(
  drafts: BlogArticleDraft[],
  analyticsMap: BlogAnalyticsMap,
  range: BlogAnalyticsRange,
): BlogDashboardSummary {
  const today = getTodayIsoDate();
  const rangeDays = getRangeDays(range);
  const cutoffDate = rangeDays ? addDaysIso(today, -(rangeDays - 1)) : null;
  const prevCutoffStart = rangeDays ? addDaysIso(today, -(rangeDays * 2 - 1)) : null;

  const dailyBuckets = new Map<string, { views: number; weightedReadSeconds: number; weight: number }>();
  const articleRows: DashboardArticleRow[] = [];
  const keywordRows: DashboardKeywordRow[] = [];

  let previousPeriodViews = 0;
  let hasRecordedData = false;

  for (const draft of drafts) {
    const metrics = computeArticleMetrics(draft);
    const seo = analyzeBlogSeo(draft);
    const record = analyticsMap[draft.id];

    const estReadSeconds = Math.max(60, metrics.readingMinutes * 60);
    const history = record?.dailyHistory || [];

    if (history.length > 0 || (record?.totalViews || 0) > 0 || (record?.keywordRankings.length || 0) > 0) {
      hasRecordedData = true;
    }

    const filteredPoints = cutoffDate ? history.filter((pt) => pt.date >= cutoffDate) : history;

    if (cutoffDate && prevCutoffStart) {
      for (const pt of history) {
        if (pt.date >= prevCutoffStart && pt.date < cutoffDate) {
          previousPeriodViews += pt.views;
        }
      }
    }

    let articleViews = 0;
    let articleWeightedRead = 0;
    let articleWeight = 0;

    if (filteredPoints.length > 0) {
      for (const pt of filteredPoints) {
        articleViews += pt.views;

        const weight = Math.max(1, pt.views);
        articleWeightedRead += pt.avgReadSeconds * weight;
        articleWeight += weight;

        const existingBucket = dailyBuckets.get(pt.date) || { views: 0, weightedReadSeconds: 0, weight: 0 };
        existingBucket.views += pt.views;
        existingBucket.weightedReadSeconds += pt.avgReadSeconds * weight;
        existingBucket.weight += weight;
        dailyBuckets.set(pt.date, existingBucket);
      }
    } else if (!cutoffDate && record && record.totalViews > 0) {
      articleViews = record.totalViews;
      articleWeightedRead = record.avgReadSeconds * record.totalViews;
      articleWeight = record.totalViews;
    }

    const avgReadSeconds = articleWeight > 0 ? Math.round(articleWeightedRead / articleWeight) : 0;

    const completionPct = avgReadSeconds > 0 ? Math.min(100, Math.round((avgReadSeconds / estReadSeconds) * 100)) : 0;

    const isPublished = Boolean(draft.publishedToBlogger || draft.publishedToProject);

    const publishedTarget = draft.publishedToBlogger
      ? 'Blogger'
      : draft.publishedToProject
        ? `/${draft.publishedToProject.slug}`
        : undefined;

    // Merge focus keywords from draft + tracked keywordRankings from analytics store
    const rankingByLower = new Map<string, BlogKeywordRanking>();

    for (const r of record?.keywordRankings || []) {
      rankingByLower.set(r.keyword.toLowerCase(), r);
    }

    const mergedKeywords = new Map<string, { keyword: string; isFocus: boolean }>();

    for (const kw of draft.keywords) {
      const clean = kw.trim();

      if (clean) {
        mergedKeywords.set(clean.toLowerCase(), { keyword: clean, isFocus: true });
      }
    }

    for (const r of record?.keywordRankings || []) {
      const key = r.keyword.toLowerCase();

      if (!mergedKeywords.has(key)) {
        mergedKeywords.set(key, { keyword: r.keyword, isFocus: false });
      }
    }

    let bestKeywordRank: number | null = null;

    for (const [lowerKey, meta] of mergedKeywords.entries()) {
      const rankEntry = rankingByLower.get(lowerKey);
      const seoKw = seo.keywordStats.find((s) => s.keyword.toLowerCase() === lowerKey);

      const position = rankEntry?.position ?? null;
      const previousPosition = rankEntry?.previousPosition ?? null;

      if (position !== null && (bestKeywordRank === null || position < bestKeywordRank)) {
        bestKeywordRank = position;
      }

      const placements = seoKw
        ? [
            seoKw.inTitle ? 'Title' : null,
            seoKw.inSlug ? 'Slug' : null,
            seoKw.inMetaDescription ? 'Meta' : null,
            seoKw.inHeadings ? 'H2' : null,
          ].filter((x): x is string => Boolean(x))
        : [];

      keywordRows.push({
        articleId: draft.id,
        articleTitle: draft.title || 'Untitled Blog Article',
        articleSlug: draft.slug,
        keyword: meta.keyword,
        position,
        previousPosition,
        rankDelta: getRankDelta(position, previousPosition),
        densityPct: seoKw?.densityPct ?? 0,
        densityStatus: seoKw?.status ?? 'missing',
        placements,
        lastChecked: rankEntry?.lastChecked || draft.updatedAt.slice(0, 10),
        isFocusKeyword: meta.isFocus,
      });
    }

    articleRows.push({
      articleId: draft.id,
      title: draft.title || 'Untitled Blog Article',
      slug: draft.slug,
      category: draft.category || 'Guides',
      language: draft.language || 'English',
      status: isPublished ? 'Published' : 'Draft',
      publishedTarget,
      wordCount: metrics.wordCount,
      estReadMinutes: metrics.readingMinutes,
      estReadSeconds,
      views: articleViews,
      avgReadSeconds,
      completionPct,
      seoScore: seo.score,
      seoGrade: seo.grade,
      trackedKeywordsCount: mergedKeywords.size,
      bestKeywordRank,
      updatedAt: draft.updatedAt.slice(0, 10),
    });
  }

  const dailyTrend: DashboardDailyTrendPoint[] = Array.from(dailyBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, bucket]) => ({
      date,
      label: formatShortDateLabel(date),
      views: bucket.views,
      avgReadSeconds: bucket.weight > 0 ? Math.round(bucket.weightedReadSeconds / bucket.weight) : 0,
    }));

  const totalViews = articleRows.reduce((sum, row) => sum + row.views, 0);

  const viewsDeltaPct =
    previousPeriodViews > 0 ? Math.round(((totalViews - previousPeriodViews) / previousPeriodViews) * 100) : null;

  const articlesWithReadTime = articleRows.filter((r) => r.avgReadSeconds > 0);
  const weightedReadSum = articlesWithReadTime.reduce((sum, r) => sum + r.avgReadSeconds * Math.max(1, r.views), 0);
  const weightedReadDenominator = articlesWithReadTime.reduce((sum, r) => sum + Math.max(1, r.views), 0);
  const avgReadSeconds = weightedReadDenominator > 0 ? Math.round(weightedReadSum / weightedReadDenominator) : 0;

  const avgEstReadSeconds =
    articleRows.length > 0
      ? Math.round(articleRows.reduce((sum, r) => sum + r.estReadSeconds, 0) / articleRows.length)
      : 0;

  const completionRatePct =
    articlesWithReadTime.length > 0
      ? Math.round(articlesWithReadTime.reduce((sum, r) => sum + r.completionPct, 0) / articlesWithReadTime.length)
      : 0;

  const rankedRows = keywordRows.filter((k) => k.position !== null);
  const top10KeywordsCount = rankedRows.filter((k) => (k.position ?? 999) <= 10).length;

  const avgRankPosition =
    rankedRows.length > 0
      ? Number((rankedRows.reduce((sum, k) => sum + (k.position ?? 0), 0) / rankedRows.length).toFixed(1))
      : null;

  const avgSeoScore =
    articleRows.length > 0 ? Math.round(articleRows.reduce((sum, r) => sum + r.seoScore, 0) / articleRows.length) : 0;

  return {
    range,
    hasRecordedData,
    totalViews,
    viewsDeltaPct,
    avgReadSeconds,
    estReadSeconds: avgEstReadSeconds,
    completionRatePct,
    trackedKeywordsCount: keywordRows.length,
    rankedKeywordsCount: rankedRows.length,
    top10KeywordsCount,
    avgRankPosition,
    avgSeoScore,
    publishedArticlesCount: articleRows.filter((r) => r.status === 'Published').length,
    totalArticlesCount: articleRows.length,
    dailyTrend,
    articleRows,
    keywordRows: keywordRows.sort((a, b) => {
      if (a.position === null && b.position === null) {
        return a.keyword.localeCompare(b.keyword);
      }

      if (a.position === null) {
        return 1;
      }

      if (b.position === null) {
        return -1;
      }

      return a.position - b.position;
    }),
  };
}

export function seedSampleBlogAnalytics(drafts: BlogArticleDraft[]): BlogAnalyticsMap {
  initBlogAnalytics();

  const today = getTodayIsoDate();
  const nextMap: BlogAnalyticsMap = { ...blogAnalyticsStore.get() };

  drafts.forEach((draft, draftIndex) => {
    const metrics = computeArticleMetrics(draft);
    const estReadSec = Math.max(150, metrics.readingMinutes * 60);
    const seedFactor = (draftIndex % 5) + 1;

    const dailyHistory: BlogDailyViewPoint[] = [];

    for (let offset = 13; offset >= 0; offset--) {
      const date = addDaysIso(today, -offset);
      const dayWave = ((14 - offset) * 19 + seedFactor * 37 + (offset % 3) * 23) % 180;
      const views = Math.max(24, Math.round(((85 + dayWave) * (1 + (14 - offset) * 0.045)) / seedFactor));
      const readRatio = Math.min(0.96, Math.max(0.58, 0.72 + (((offset + draftIndex) % 5) - 2) * 0.06));
      const avgReadSeconds = Math.round(estReadSec * readRatio);

      dailyHistory.push({
        date,
        views,
        avgReadSeconds,
      });
    }

    const baseKeywords =
      draft.keywords.length > 0
        ? draft.keywords
        : [draft.slug.replace(/-/g, ' ').trim() || 'editorial workflow', `${draft.category.toLowerCase()} guide`];

    const keywordRankings: BlogKeywordRanking[] = baseKeywords.slice(0, 6).map((kw, kwIdx) => {
      const currentPos = Math.min(42, 3 + draftIndex * 3 + kwIdx * 5);
      const delta = kwIdx % 3 === 0 ? 3 : kwIdx % 3 === 1 ? -1 : 2;
      const prevPos = Math.max(1, currentPos + delta);

      return {
        keyword: kw,
        position: currentPos,
        previousPosition: prevPos,
        targetUrl: draft.publishedToBlogger?.url || `/blog/${draft.slug}`,
        lastChecked: today,
      };
    });

    nextMap[draft.id] = recalculateRecordTotals({
      articleId: draft.id,
      totalViews: 0,
      avgReadSeconds: 0,
      dailyHistory,
      keywordRankings,
      updatedAt: new Date().toISOString(),
      isSimulated: true,
    });
  });

  blogAnalyticsStore.set(nextMap);
  persistAnalytics(nextMap);

  return nextMap;
}

function csvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);

  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

export function buildBlogAnalyticsCsv(summary: BlogDashboardSummary): string {
  const lines: string[] = [
    [
      'Section',
      'Article',
      'Slug',
      'Status',
      'Views',
      'Est Read (min)',
      'Avg Read Time',
      'Completion %',
      'SEO Score',
      'Keyword',
      'SERP Rank',
      'Previous Rank',
      'Rank Delta',
      'Density %',
      'Last Checked',
    ].join(','),
  ];

  for (const row of summary.articleRows) {
    lines.push(
      [
        'Article Performance',
        row.title,
        row.slug,
        row.status,
        row.views,
        row.estReadMinutes,
        formatDuration(row.avgReadSeconds),
        `${row.completionPct}%`,
        `${row.seoScore}/100`,
        '',
        row.bestKeywordRank ?? '',
        '',
        '',
        '',
        row.updatedAt,
      ]
        .map(csvCell)
        .join(','),
    );
  }

  for (const kw of summary.keywordRows) {
    lines.push(
      [
        'Keyword Ranking',
        kw.articleTitle,
        kw.articleSlug,
        '',
        '',
        '',
        '',
        '',
        '',
        kw.keyword,
        kw.position ?? 'Unranked',
        kw.previousPosition ?? '',
        kw.rankDelta ?? '',
        `${kw.densityPct.toFixed(2)}%`,
        kw.lastChecked,
      ]
        .map(csvCell)
        .join(','),
    );
  }

  return `${lines.join('\n')}\n`;
}

export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];

  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const cleaned = csvText.replace(/^\uFEFF/, '');

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }

      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.length > 0));
}

function parseDurationToSeconds(raw: string): number {
  const trimmed = raw.trim();

  if (!trimmed) {
    return 0;
  }

  const mmss = trimmed.match(/^(\d+):(\d{1,2})$/);

  if (mmss) {
    return Number.parseInt(mmss[1], 10) * 60 + Number.parseInt(mmss[2], 10);
  }

  const minSec = trimmed.match(/(?:(\d+)\s*m(?:in)?)?\s*(?:(\d+)\s*s(?:ec)?)?/i);

  if (minSec && (minSec[1] || minSec[2])) {
    return (Number.parseInt(minSec[1] || '0', 10) || 0) * 60 + (Number.parseInt(minSec[2] || '0', 10) || 0);
  }

  const num = Number.parseFloat(trimmed.replace(/,/g, ''));

  return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
}

function parseNumericCell(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '').replace(/%$/, '');

  if (!cleaned || cleaned.toLowerCase() === 'unranked') {
    return null;
  }

  const parsed = Number.parseFloat(cleaned);

  return Number.isFinite(parsed) ? parsed : null;
}

function findHeaderIndex(headers: string[], candidates: string[]): number {
  return headers.findIndex((header) => candidates.includes(header));
}

function resolveDraftForCsvRow(
  drafts: BlogArticleDraft[],
  articleTitle: string,
  slug: string,
  pageUrl: string,
  fallbackDraftId?: string,
): BlogArticleDraft | null {
  const lowerSlug = slug.trim().toLowerCase();
  const lowerTitle = articleTitle.trim().toLowerCase();
  const lowerUrl = pageUrl.trim().toLowerCase();

  if (lowerSlug) {
    const bySlug = drafts.find((d) => d.slug.trim().toLowerCase() === lowerSlug);

    if (bySlug) {
      return bySlug;
    }
  }

  if (lowerUrl) {
    const byUrl = drafts.find(
      (d) =>
        (d.publishedToBlogger?.url && d.publishedToBlogger.url.toLowerCase() === lowerUrl) ||
        (d.slug && lowerUrl.includes(d.slug.toLowerCase())),
    );

    if (byUrl) {
      return byUrl;
    }
  }

  if (lowerTitle) {
    const byTitle = drafts.find((d) => d.title.trim().toLowerCase() === lowerTitle);

    if (byTitle) {
      return byTitle;
    }
  }

  if (fallbackDraftId) {
    return drafts.find((d) => d.id === fallbackDraftId) || null;
  }

  return drafts[0] || null;
}

export function importBlogAnalyticsCsv(
  csvText: string,
  drafts: BlogArticleDraft[],
  fallbackArticleId?: string,
): BlogCsvImportResult {
  initBlogAnalytics();

  const rows = parseCsvRows(csvText);

  if (rows.length < 2) {
    return {
      importedSnapshots: 0,
      importedKeywords: 0,
      skippedRows: 0,
      warnings: ['CSV must include a header row and at least one data row.'],
    };
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const sectionIdx = findHeaderIndex(headers, ['section', 'type']);
  const articleIdx = findHeaderIndex(headers, ['article', 'title', 'article title']);
  const slugIdx = findHeaderIndex(headers, ['slug', 'article slug']);
  const pageIdx = findHeaderIndex(headers, ['page', 'top pages', 'url', 'target url']);
  const dateIdx = findHeaderIndex(headers, ['date', 'last checked', 'day']);
  const viewsIdx = findHeaderIndex(headers, ['views', 'clicks', 'pageviews', 'sessions']);
  const readTimeIdx = findHeaderIndex(headers, ['avg read time', 'read time', 'read_seconds', 'avg_read_seconds']);
  const keywordIdx = findHeaderIndex(headers, ['keyword', 'query', 'top queries']);
  const rankIdx = findHeaderIndex(headers, ['serp rank', 'position', 'rank', 'average position']);
  const prevRankIdx = findHeaderIndex(headers, ['previous rank', 'prev rank', 'previous position']);

  if (viewsIdx === -1 && keywordIdx === -1 && rankIdx === -1) {
    return {
      importedSnapshots: 0,
      importedKeywords: 0,
      skippedRows: rows.length - 1,
      warnings: [
        'Unrecognized CSV columns. Include Views/Clicks or Keyword/Query/Position headers (NovaBuilder or Search Console CSV).',
      ],
    };
  }

  let importedSnapshots = 0;
  let importedKeywords = 0;
  let skippedRows = 0;

  const warnings: string[] = [];

  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    const section = sectionIdx >= 0 ? (cells[sectionIdx] || '').toLowerCase() : '';
    const articleTitle = articleIdx >= 0 ? cells[articleIdx] || '' : '';
    const slug = slugIdx >= 0 ? cells[slugIdx] || '' : '';
    const pageUrl = pageIdx >= 0 ? cells[pageIdx] || '' : '';
    const rawDate = dateIdx >= 0 ? cells[dateIdx] || '' : '';
    const isoDate = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : getTodayIsoDate();

    const targetDraft = resolveDraftForCsvRow(drafts, articleTitle, slug, pageUrl, fallbackArticleId);

    if (!targetDraft) {
      skippedRows++;
      continue;
    }

    const rawKeyword = keywordIdx >= 0 ? (cells[keywordIdx] || '').trim() : '';
    const rawRank = rankIdx >= 0 ? parseNumericCell(cells[rankIdx] || '') : null;
    const rawPrevRank = prevRankIdx >= 0 ? parseNumericCell(cells[prevRankIdx] || '') : null;
    const rawViews = viewsIdx >= 0 ? parseNumericCell(cells[viewsIdx] || '') : null;
    const rawReadTime = readTimeIdx >= 0 ? parseDurationToSeconds(cells[readTimeIdx] || '') : 0;

    let handledRow = false;

    if (rawKeyword && section !== 'article performance') {
      const normalizedRank = rawRank !== null && rawRank >= 1 ? Math.min(100, Math.round(rawRank)) : null;
      const existingMap = blogAnalyticsStore.get();
      const prevRecord = existingMap[targetDraft.id];
      const existingKw = prevRecord?.keywordRankings.find((k) => k.keyword.toLowerCase() === rawKeyword.toLowerCase());

      upsertKeywordRanking({
        articleId: targetDraft.id,
        keyword: rawKeyword,
        position: normalizedRank,
        targetUrl: pageUrl || targetDraft.publishedToBlogger?.url || `/blog/${targetDraft.slug}`,
        lastChecked: isoDate,
      });

      if (rawPrevRank !== null && rawPrevRank >= 1 && !existingKw?.previousPosition) {
        const currentMap = blogAnalyticsStore.get();
        const rec = currentMap[targetDraft.id];

        if (rec) {
          const updatedRankings = rec.keywordRankings.map((item) =>
            item.keyword.toLowerCase() === rawKeyword.toLowerCase()
              ? { ...item, previousPosition: Math.min(100, Math.round(rawPrevRank)) }
              : item,
          );

          const nextMap = { ...currentMap, [targetDraft.id]: { ...rec, keywordRankings: updatedRankings } };
          blogAnalyticsStore.set(nextMap);
          persistAnalytics(nextMap);
        }
      }

      importedKeywords++;
      handledRow = true;
    }

    if (rawViews !== null && rawViews >= 0 && section !== 'keyword ranking') {
      recordArticleAnalyticsSnapshot({
        articleId: targetDraft.id,
        date: isoDate,
        views: Math.round(rawViews),
        mode: 'set',
        avgReadSeconds: rawReadTime,
      });
      importedSnapshots++;
      handledRow = true;
    }

    if (!handledRow) {
      skippedRows++;
    }
  }

  if (skippedRows > 0 && warnings.length === 0) {
    warnings.push(`${skippedRows} row(s) skipped because no matching draft or metric value was found.`);
  }

  return {
    importedSnapshots,
    importedKeywords,
    skippedRows,
    warnings,
  };
}

export interface BloggerPostMatchResult {
  matchedDraftId: string | null;
  post: BloggerSyncedPostSummary;
}

export function matchBloggerPostsToDrafts(
  posts: BloggerSyncedPostSummary[],
  drafts: BlogArticleDraft[],
): BloggerPostMatchResult[] {
  return posts.map((post) => {
    const lowerUrl = post.url.trim().toLowerCase();
    const lowerTitle = post.title.trim().toLowerCase();

    const byPostId = drafts.find((d) => d.publishedToBlogger?.postId === post.id);

    if (byPostId) {
      return { matchedDraftId: byPostId.id, post };
    }

    const byUrl = lowerUrl
      ? drafts.find((d) => d.publishedToBlogger?.url && d.publishedToBlogger.url.trim().toLowerCase() === lowerUrl)
      : undefined;

    if (byUrl) {
      return { matchedDraftId: byUrl.id, post };
    }

    const byTitle = lowerTitle ? drafts.find((d) => d.title.trim().toLowerCase() === lowerTitle) : undefined;

    return {
      matchedDraftId: byTitle?.id || null,
      post,
    };
  });
}
