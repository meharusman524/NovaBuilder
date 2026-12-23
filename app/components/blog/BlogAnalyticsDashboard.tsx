import { useStore } from '@nanostores/react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Check,
  Download,
  Edit3,
  ExternalLink,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  blogAnalyticsStore,
  buildBlogAnalyticsCsv,
  buildBlogDashboardSummary,
  formatCompactNumber,
  formatDuration,
  getTodayIsoDate,
  importBlogAnalyticsCsv,
  initBlogAnalytics,
  matchBloggerPostsToDrafts,
  recordArticleAnalyticsSnapshot,
  removeKeywordRanking,
  resetBlogAnalytics,
  seedSampleBlogAnalytics,
  upsertKeywordRanking,
  type DashboardArticleRow,
  type DashboardKeywordRow,
} from '~/lib/blog/blogAnalyticsStore';
import type { BlogAnalyticsRange, BlogArticleDraft, BlogCsvImportResult, BloggerSyncedBlogStats } from '~/types/blog';

interface BlogAnalyticsDashboardProps {
  drafts: BlogArticleDraft[];
  activeDraftId: string;
  onSelectDraftAndEdit: (articleId: string) => void;
  onAddKeywordToDraft?: (articleId: string, keyword: string) => void;
  onRemoveKeywordFromDraft?: (articleId: string, keyword: string) => void;
  bloggerBlogId?: string;
  bloggerAccessToken?: string;
  bloggerApiKey?: string;
  bloggerOAuthConnected?: boolean;
  onOpenPublishTab?: () => void;
}

type StatusFilter = 'all' | 'published' | 'draft';
type ArticleSortField = 'views' | 'avgReadSeconds' | 'completionPct' | 'seoScore';
type KeywordTierFilter = 'all' | 'top3' | 'top10' | 'mid' | 'unranked';
type ChartMetric = 'views' | 'readingTime';

const RANGE_OPTIONS: Array<{ id: BlogAnalyticsRange; label: string }> = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: 'all', label: 'All' },
];

export function BlogAnalyticsDashboard({
  drafts,
  activeDraftId,
  onSelectDraftAndEdit,
  onAddKeywordToDraft,
  onRemoveKeywordFromDraft,
  bloggerBlogId,
  bloggerAccessToken,
  bloggerApiKey,
  bloggerOAuthConnected,
  onOpenPublishTab,
}: BlogAnalyticsDashboardProps) {
  const analyticsMap = useStore(blogAnalyticsStore);

  const [range, setRange] = useState<BlogAnalyticsRange>('30d');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('views');
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  const [sortField, setSortField] = useState<ArticleSortField>('views');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [keywordTier, setKeywordTier] = useState<KeywordTierFilter>('all');

  // Inline Snapshot Logger state
  const [showSnapshotForm, setShowSnapshotForm] = useState(false);
  const [snapshotArticleId, setSnapshotArticleId] = useState(activeDraftId || drafts[0]?.id || '');
  const [snapshotDate, setSnapshotDate] = useState(() => getTodayIsoDate());
  const [snapshotViews, setSnapshotViews] = useState('120');
  const [snapshotMode, setSnapshotMode] = useState<'add' | 'set'>('add');
  const [snapshotReadMins, setSnapshotReadMins] = useState('3');
  const [snapshotReadSecs, setSnapshotReadSecs] = useState('45');
  const [snapshotKeyword, setSnapshotKeyword] = useState('');
  const [snapshotRank, setSnapshotRank] = useState('');

  // Inline Add Keyword Ranking form
  const [newKwArticleId, setNewKwArticleId] = useState(activeDraftId || drafts[0]?.id || '');
  const [newKwText, setNewKwText] = useState('');
  const [newKwPosition, setNewKwPosition] = useState('');

  // Inline Edit Rank state
  const [editingKwKey, setEditingKwKey] = useState<string | null>(null);
  const [editingKwRankValue, setEditingKwRankValue] = useState('');

  // CSV Import & Blogger Sync state
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const [csvImportResult, setCsvImportResult] = useState<BlogCsvImportResult | null>(null);
  const [bloggerSyncBusy, setBloggerSyncBusy] = useState(false);
  const [bloggerSyncError, setBloggerSyncError] = useState<string | null>(null);
  const [bloggerStats, setBloggerStats] = useState<BloggerSyncedBlogStats | null>(null);

  useEffect(() => {
    initBlogAnalytics();
  }, []);

  useEffect(() => {
    if (activeDraftId) {
      setSnapshotArticleId((prev) => (drafts.some((d) => d.id === prev) ? prev : activeDraftId));
      setNewKwArticleId((prev) => (drafts.some((d) => d.id === prev) ? prev : activeDraftId));
    }
  }, [activeDraftId, drafts]);

  const summary = useMemo(() => buildBlogDashboardSummary(drafts, analyticsMap, range), [drafts, analyticsMap, range]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const isSimulatedActive = useMemo(() => {
    return Object.values(analyticsMap).some((rec) => Boolean(rec?.isSimulated));
  }, [analyticsMap]);

  const filteredArticles = useMemo(() => {
    const filtered = summary.articleRows.filter((row) => {
      if (statusFilter === 'published' && row.status !== 'Published') {
        return false;
      }

      if (statusFilter === 'draft' && row.status !== 'Draft') {
        return false;
      }

      if (!normalizedQuery) {
        return true;
      }

      return (
        row.title.toLowerCase().includes(normalizedQuery) ||
        row.slug.toLowerCase().includes(normalizedQuery) ||
        row.category.toLowerCase().includes(normalizedQuery)
      );
    });

    return [...filtered].sort((a, b) => {
      const valA = a[sortField];
      const valB = b[sortField];
      const diff = sortDir === 'asc' ? valA - valB : valB - valA;

      return diff !== 0 ? diff : a.title.localeCompare(b.title);
    });
  }, [summary.articleRows, statusFilter, normalizedQuery, sortField, sortDir]);

  const filteredKeywords = useMemo(() => {
    return summary.keywordRows.filter((row) => {
      if (keywordTier === 'top3' && (row.position === null || row.position > 3)) {
        return false;
      }

      if (keywordTier === 'top10' && (row.position === null || row.position > 10)) {
        return false;
      }

      if (keywordTier === 'mid' && (row.position === null || row.position <= 10 || row.position > 50)) {
        return false;
      }

      if (keywordTier === 'unranked' && row.position !== null) {
        return false;
      }

      if (!normalizedQuery) {
        return true;
      }

      return (
        row.keyword.toLowerCase().includes(normalizedQuery) || row.articleTitle.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [summary.keywordRows, keywordTier, normalizedQuery]);

  const engagementList = useMemo(() => {
    return [...filteredArticles]
      .sort((a, b) => b.avgReadSeconds - a.avgReadSeconds || b.estReadSeconds - a.estReadSeconds)
      .slice(0, 6);
  }, [filteredArticles]);

  const handleToggleSort = (field: ArticleSortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const handleOpenSnapshotForArticle = (articleId: string) => {
    setSnapshotArticleId(articleId);
    setShowSnapshotForm(true);
  };

  const handleSaveSnapshot = (e: React.FormEvent) => {
    e.preventDefault();

    const targetId = snapshotArticleId || drafts[0]?.id;

    if (!targetId) {
      return;
    }

    const parsedViews = Math.max(0, Number.parseInt(snapshotViews || '0', 10) || 0);
    const mins = Math.max(0, Number.parseInt(snapshotReadMins || '0', 10) || 0);
    const secs = Math.min(59, Math.max(0, Number.parseInt(snapshotReadSecs || '0', 10) || 0));
    const totalReadSeconds = mins * 60 + secs;

    recordArticleAnalyticsSnapshot({
      articleId: targetId,
      date: snapshotDate,
      views: parsedViews,
      avgReadSeconds: totalReadSeconds,
      mode: snapshotMode,
    });

    const cleanKw = snapshotKeyword.trim();

    if (cleanKw) {
      const parsedPos = Number.parseInt(snapshotRank, 10);
      upsertKeywordRanking({
        articleId: targetId,
        keyword: cleanKw,
        position: Number.isFinite(parsedPos) && parsedPos >= 1 ? parsedPos : null,
        checkedAt: snapshotDate,
      });
      onAddKeywordToDraft?.(targetId, cleanKw);
    }

    setSnapshotKeyword('');
    setSnapshotRank('');
    setShowSnapshotForm(false);
  };

  const handleTrackKeywordSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const targetId = newKwArticleId || drafts[0]?.id;
    const cleanKw = newKwText.trim();

    if (!targetId || !cleanKw) {
      return;
    }

    const parsedPos = Number.parseInt(newKwPosition, 10);

    upsertKeywordRanking({
      articleId: targetId,
      keyword: cleanKw,
      position: Number.isFinite(parsedPos) && parsedPos >= 1 ? parsedPos : null,
    });
    onAddKeywordToDraft?.(targetId, cleanKw);

    setNewKwText('');
    setNewKwPosition('');
  };

  const handleSaveInlineRank = (row: DashboardKeywordRow) => {
    const trimmed = editingKwRankValue.trim();
    const parsed = trimmed ? Number.parseInt(trimmed, 10) : NaN;
    const nextPos = Number.isFinite(parsed) && parsed >= 1 ? parsed : null;

    upsertKeywordRanking({
      articleId: row.articleId,
      keyword: row.keyword,
      position: nextPos,
    });

    setEditingKwKey(null);
    setEditingKwRankValue('');
  };

  const handleRemoveTrackedKeyword = (row: DashboardKeywordRow) => {
    removeKeywordRanking(row.articleId, row.keyword);
    onRemoveKeywordFromDraft?.(row.articleId, row.keyword);
  };

  const handleExportCsv = () => {
    if (typeof window === 'undefined') {
      return;
    }

    const csv = buildBlogAnalyticsCsv(summary);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `blog-studio-analytics-${getTodayIsoDate()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCsvFile = async (file: File | null | undefined) => {
    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const result = importBlogAnalyticsCsv(text, drafts, activeDraftId || drafts[0]?.id);
      setCsvImportResult(result);
    } catch {
      setCsvImportResult({
        importedSnapshots: 0,
        importedKeywords: 0,
        skippedRows: 0,
        warnings: ['Could not read the selected CSV file. Please try again.'],
      });
    } finally {
      if (csvInputRef.current) {
        csvInputRef.current.value = '';
      }
    }
  };

  const handleSyncBloggerStats = async () => {
    const resolvedBlogId = (
      bloggerBlogId ||
      drafts.find((d) => d.publishedToBlogger?.blogId)?.publishedToBlogger?.blogId ||
      ''
    ).trim();

    if (!resolvedBlogId) {
      setBloggerSyncError('Add or select a Blogger Blog ID in the WordPress & Blogger tab first.');
      return;
    }

    setBloggerSyncBusy(true);
    setBloggerSyncError(null);

    try {
      const response = await fetch('/api/blog/blogger-stats', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blogId: resolvedBlogId,
          accessToken: bloggerAccessToken?.trim() || undefined,
          apiKey: bloggerApiKey?.trim() || undefined,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as BloggerSyncedBlogStats & { error?: string };

      if (!response.ok || !payload?.blog?.id) {
        setBloggerSyncError(payload.error || 'Could not sync Blogger stats right now.');
        return;
      }

      setBloggerStats(payload);
    } catch {
      setBloggerSyncError('Network error while syncing Blogger stats.');
    } finally {
      setBloggerSyncBusy(false);
    }
  };

  const bloggerPostMatches = useMemo(() => {
    return bloggerStats ? matchBloggerPostsToDrafts(bloggerStats.posts, drafts) : [];
  }, [bloggerStats, drafts]);

  const totalSyncedComments = useMemo(() => {
    return bloggerStats ? bloggerStats.posts.reduce((sum, p) => sum + p.commentCount, 0) : 0;
  }, [bloggerStats]);

  // Chart Geometry
  const trendPoints = summary.dailyTrend;

  const activeTrendIdx =
    hoveredTrendIdx !== null && hoveredTrendIdx >= 0 && hoveredTrendIdx < trendPoints.length
      ? hoveredTrendIdx
      : trendPoints.length > 0
        ? trendPoints.length - 1
        : null;

  const activeTrendPoint = activeTrendIdx !== null ? trendPoints[activeTrendIdx] : null;

  const chartWidth = 640;
  const chartHeight = 190;
  const padX = 28;
  const padY = 20;
  const usableW = chartWidth - padX * 2;
  const usableH = chartHeight - padY * 2;

  const maxChartValue = useMemo(() => {
    if (trendPoints.length === 0) {
      return 100;
    }

    const values = trendPoints.map((p) => (chartMetric === 'views' ? p.views : p.avgReadSeconds));

    return Math.max(10, ...values);
  }, [trendPoints, chartMetric]);

  const svgCoords = useMemo(() => {
    return trendPoints.map((pt, idx) => {
      const val = chartMetric === 'views' ? pt.views : pt.avgReadSeconds;

      const x =
        trendPoints.length === 1 ? padX + usableW / 2 : padX + (idx / Math.max(1, trendPoints.length - 1)) * usableW;

      const y = padY + usableH - (val / maxChartValue) * usableH;

      return { x, y, pt, val };
    });
  }, [trendPoints, chartMetric, maxChartValue, usableW, usableH]);

  const linePath = svgCoords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');

  const areaPath =
    svgCoords.length > 0
      ? `${linePath} L ${svgCoords[svgCoords.length - 1].x.toFixed(1)} ${(padY + usableH).toFixed(1)} L ${svgCoords[0].x.toFixed(1)} ${(padY + usableH).toFixed(1)} Z`
      : '';

  return (
    <div className="flex-1 overflow-y-auto modern-scrollbar p-5 space-y-5" aria-label="Blog Analytics Dashboard">
      {isSimulatedActive && (
        <div className="rounded-xl border border-purple-500/40 bg-purple-950/30 px-4 py-2.5 text-xs text-purple-200 flex items-center justify-between gap-3 shadow-md">
          <span className="inline-flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-purple-400 animate-pulse shrink-0" />
            <span className="font-semibold text-white">Simulated Sample Data Active</span> — showing telemetry preview.
            Log live snapshots or reset data anytime.
          </span>
          <button
            type="button"
            onClick={() => resetBlogAnalytics()}
            className="rounded-lg bg-purple-900/50 px-2.5 py-1 text-[11px] text-purple-200 hover:bg-purple-800/60 cursor-pointer whitespace-nowrap"
          >
            Clear Sample Data
          </button>
        </div>
      )}

      {/* Top Filter & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
              type="text"
              aria-label="Filter dashboard articles or keywords"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search articles or keywords..."
              className="w-full rounded-lg border border-white/[0.1] bg-[#130F28] pl-8 pr-3 py-1.5 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
            />
          </div>

          <div
            role="group"
            aria-label="Filter articles by publication status"
            className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#130F28] p-0.5"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'published', label: 'Published' },
                { id: 'draft', label: 'Drafts' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                style={{
                  backgroundColor: statusFilter === opt.id ? '#6D28D9' : 'transparent',
                  color: statusFilter === opt.id ? '#FFFFFF' : '#9CA3AF',
                }}
                className="rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Select analytics time range"
            className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#130F28] p-0.5"
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                style={{
                  backgroundColor: range === opt.id ? '#6D28D9' : 'transparent',
                  color: range === opt.id ? '#FFFFFF' : '#9CA3AF',
                }}
                className="rounded-md px-2.5 py-1 font-mono text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!summary.hasRecordedData ? (
            <button
              type="button"
              onClick={() => seedSampleBlogAnalytics(drafts)}
              style={{ backgroundColor: '#1A1630' }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/35 px-3 py-1.5 text-xs font-medium text-purple-200 hover:bg-purple-600/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles size={13} />
              <span>Load Sample Data</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => resetBlogAnalytics()}
              style={{ backgroundColor: '#1A1630' }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs font-medium text-gray-300 hover:border-rose-400/40 hover:text-rose-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw size={12} />
              <span>Reset Data</span>
            </button>
          )}

          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            aria-label="Import analytics CSV file"
            className="hidden"
            onChange={(e) => void handleImportCsvFile(e.target.files?.[0])}
          />

          <button
            type="button"
            disabled={bloggerSyncBusy}
            onClick={() => void handleSyncBloggerStats()}
            style={{ backgroundColor: '#1A1630' }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/35 px-3 py-1.5 text-xs font-medium text-purple-200 hover:bg-purple-600/20 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {bloggerSyncBusy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            <span>{bloggerSyncBusy ? 'Syncing…' : 'Sync Blogger'}</span>
          </button>

          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            style={{ backgroundColor: '#1A1630' }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-gray-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload size={13} />
            <span>Import CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            style={{ backgroundColor: '#1A1630' }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-gray-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download size={13} />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSnapshotForm((prev) => !prev)}
            style={{ background: 'linear-gradient(90deg, #6D28D9 0%, #7C3AED 100%)' }}
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus size={13} />
            <span>Log Snapshot</span>
          </button>
        </div>
      </div>

      {/* CSV Import Result Feedback */}
      {csvImportResult && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/35 bg-emerald-950/25 px-4 py-2.5 text-xs text-emerald-100 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="space-y-0.5">
            <div>
              Imported <span className="font-semibold text-white">{csvImportResult.importedSnapshots}</span> traffic
              snapshot(s) and <span className="font-semibold text-white">{csvImportResult.importedKeywords}</span>{' '}
              keyword ranking(s).
            </div>
            {csvImportResult.warnings.length > 0 && (
              <div className="text-[11px] text-amber-200">{csvImportResult.warnings.join(' ')}</div>
            )}
          </div>
          <button
            type="button"
            aria-label="Dismiss CSV import status"
            onClick={() => setCsvImportResult(null)}
            className="rounded-md p-1 text-emerald-200 hover:bg-emerald-900/40 cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Blogger Sync Error Banner */}
      {bloggerSyncError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-950/25 px-4 py-2.5 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{bloggerSyncError}</span>
          <div className="flex items-center gap-2 shrink-0">
            {!bloggerOAuthConnected && onOpenPublishTab && (
              <button
                type="button"
                onClick={onOpenPublishTab}
                className="rounded-md border border-rose-400/40 px-2 py-0.5 text-[11px] text-rose-100 hover:bg-rose-900/40 cursor-pointer"
              >
                Open Blogger Setup
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss Blogger sync error"
              onClick={() => setBloggerSyncError(null)}
              className="rounded-md p-1 text-rose-200 hover:bg-rose-900/40 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Live Blogger Stats Summary Card */}
      {bloggerStats && (
        <section
          aria-label="Synced Blogger site stats"
          className="rounded-2xl border border-purple-400/25 bg-[#130F28] px-5 py-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-white truncate">{bloggerStats.blog.name}</h3>
                {bloggerStats.blog.url && (
                  <a
                    href={bloggerStats.blog.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-purple-300 hover:text-purple-200"
                  >
                    <ExternalLink size={11} />
                    <span>Visit</span>
                  </a>
                )}
              </div>
              <p className="text-[11px] text-gray-400">
                Synced from Blogger API v3 · {bloggerStats.blog.totalPosts} live posts · {bloggerStats.blog.totalPages}{' '}
                pages · {totalSyncedComments} comments across latest {bloggerStats.posts.length} posts
              </p>
            </div>
            <button
              type="button"
              aria-label="Close Blogger synced summary"
              onClick={() => setBloggerStats(null)}
              className="rounded-md p-1 text-gray-400 hover:text-white cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>

          {bloggerPostMatches.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {bloggerPostMatches.slice(0, 6).map(({ matchedDraftId, post }) => (
                <div
                  key={post.id}
                  className="rounded-xl border border-white/[0.08] bg-[#0B0918] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-gray-100 truncate">{post.title}</div>
                    <div className="text-[11px] text-gray-400">
                      {post.commentCount} comments · {post.status}
                    </div>
                  </div>
                  {matchedDraftId ? (
                    <button
                      type="button"
                      onClick={() => onSelectDraftAndEdit(matchedDraftId)}
                      className="rounded-md border border-purple-400/35 px-2 py-1 text-[10px] font-medium text-purple-200 hover:bg-purple-600/20 shrink-0 cursor-pointer"
                    >
                      Edit Draft
                    </button>
                  ) : post.url ? (
                    <a
                      href={post.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-gray-400 hover:text-purple-200 shrink-0"
                    >
                      Open
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Empty Tracking Onboarding Banner */}
      {!summary.hasRecordedData && !showSnapshotForm && (
        <section
          aria-label="Analytics onboarding"
          className="rounded-2xl border border-white/[0.08] bg-[#130F28] px-5 py-4 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="space-y-1 max-w-2xl">
            <h3 className="text-sm font-semibold text-white">Start tracking views, reading time, and SERP rankings</h3>
            <p className="text-xs text-gray-400 leading-relaxed">
              Your article word counts, estimated reading times, and SEO readiness are synced live from your drafts.
              Record your first traffic &amp; rank snapshot from WordPress, Blogger, or Search Console—or load sample
              multi-day telemetry to preview the dashboard.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowSnapshotForm(true)}
              style={{ backgroundColor: '#6D28D9' }}
              className="rounded-lg px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap cursor-pointer"
            >
              Log First Snapshot
            </button>
            <button
              type="button"
              onClick={() => seedSampleBlogAnalytics(drafts)}
              style={{ backgroundColor: '#1A1630' }}
              className="rounded-lg border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-purple-200 hover:border-purple-400/45 whitespace-nowrap cursor-pointer"
            >
              Load Sample Tracking Data
            </button>
          </div>
        </section>
      )}

      {/* Inline Log Snapshot Form */}
      {showSnapshotForm && (
        <form
          onSubmit={handleSaveSnapshot}
          aria-label="Log article analytics snapshot"
          className="rounded-2xl border border-purple-500/35 bg-[#130F28] p-4 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Log Performance Snapshot</h3>
              <p className="text-xs text-gray-400">
                Record article page views, average reader time, and optional keyword ranking update.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close snapshot form"
              onClick={() => setShowSnapshotForm(false)}
              style={{ backgroundColor: 'transparent' }}
              className="rounded-lg p-1 text-gray-400 hover:text-white cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="snap-article" className="block text-xs font-medium text-gray-300 mb-1">
                Article
              </label>
              <select
                id="snap-article"
                value={snapshotArticleId}
                onChange={(e) => setSnapshotArticleId(e.target.value)}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 text-xs text-white focus:border-purple-500/60 focus:outline-none"
              >
                {drafts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title || 'Untitled Blog Article'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="snap-date" className="block text-xs font-medium text-gray-300 mb-1">
                Snapshot Date
              </label>
              <input
                id="snap-date"
                type="date"
                value={snapshotDate}
                onChange={(e) => setSnapshotDate(e.target.value)}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 font-mono text-xs text-white focus:border-purple-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="snap-views" className="block text-xs font-medium text-gray-300 mb-1">
                Article Views
              </label>
              <div className="flex gap-1.5">
                <input
                  id="snap-views"
                  type="number"
                  min={0}
                  value={snapshotViews}
                  onChange={(e) => setSnapshotViews(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 font-mono text-xs text-white focus:border-purple-500/60 focus:outline-none"
                />
                <select
                  aria-label="Views recording mode"
                  value={snapshotMode}
                  onChange={(e) => setSnapshotMode(e.target.value === 'set' ? 'set' : 'add')}
                  className="rounded-lg border border-white/[0.1] bg-[#0B0918] px-2 py-1.5 text-[11px] text-gray-200 focus:border-purple-500/60 focus:outline-none"
                >
                  <option value="add">+ Add</option>
                  <option value="set">Set Total</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Avg. Reading Time (m / s)</label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  aria-label="Average reading minutes"
                  min={0}
                  max={120}
                  value={snapshotReadMins}
                  onChange={(e) => setSnapshotReadMins(e.target.value)}
                  placeholder="Min"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 font-mono text-xs text-white focus:border-purple-500/60 focus:outline-none"
                />
                <input
                  type="number"
                  aria-label="Average reading seconds"
                  min={0}
                  max={59}
                  value={snapshotReadSecs}
                  onChange={(e) => setSnapshotReadSecs(e.target.value)}
                  placeholder="Sec"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 font-mono text-xs text-white focus:border-purple-500/60 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-3 items-end pt-1">
            <div>
              <label htmlFor="snap-keyword" className="block text-xs font-medium text-gray-300 mb-1">
                Optional Keyword Rank Update
              </label>
              <input
                id="snap-keyword"
                type="text"
                value={snapshotKeyword}
                onChange={(e) => setSnapshotKeyword(e.target.value)}
                placeholder="e.g., local-first ai workflow"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="snap-rank" className="block text-xs font-medium text-gray-300 mb-1">
                SERP Position (#)
              </label>
              <input
                id="snap-rank"
                type="number"
                min={1}
                max={100}
                value={snapshotRank}
                onChange={(e) => setSnapshotRank(e.target.value)}
                placeholder="1–100"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 font-mono text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSnapshotForm(false)}
                style={{ backgroundColor: '#1A1630' }}
                className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs text-gray-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ backgroundColor: '#6D28D9' }}
                className="rounded-lg px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap cursor-pointer"
              >
                Save Snapshot
              </button>
            </div>
          </div>
        </form>
      )}

      {/* 4-Column KPI Summary Strip (Single Elevation, Tabular Numerals, Zero-Pill) */}
      <section
        aria-label="Key performance metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 rounded-2xl border border-white/[0.08] bg-[#130F28] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08] overflow-hidden"
      >
        <div className="p-4 space-y-1">
          <div className="text-xs font-medium text-gray-400">Total Article Views</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {formatCompactNumber(summary.totalViews)}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-gray-400 font-mono tabular-nums">
            {summary.viewsDeltaPct !== null ? (
              <span className={summary.viewsDeltaPct >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {summary.viewsDeltaPct >= 0 ? `+${summary.viewsDeltaPct}%` : `${summary.viewsDeltaPct}%`} vs prior
              </span>
            ) : (
              <span>{summary.totalArticlesCount} tracked articles</span>
            )}
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-xs font-medium text-gray-400">Avg. Reading Time</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {summary.avgReadSeconds > 0 ? formatDuration(summary.avgReadSeconds) : '—'}
          </div>
          <div className="text-xs text-gray-400 font-mono tabular-nums">
            Est. {formatDuration(summary.estReadSeconds)} · {summary.completionRatePct}% completion
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-xs font-medium text-gray-400">Keyword Rankings</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {summary.avgRankPosition !== null ? `#${summary.avgRankPosition}` : '—'}
          </div>
          <div className="text-xs text-gray-400 font-mono tabular-nums">
            {summary.top10KeywordsCount} in Top 10 · {summary.trackedKeywordsCount} tracked
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-xs font-medium text-gray-400">Avg. SEO Readiness</div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums ${
              summary.avgSeoScore >= 80
                ? 'text-emerald-300'
                : summary.avgSeoScore >= 50
                  ? 'text-amber-300'
                  : 'text-rose-300'
            }`}
          >
            {summary.avgSeoScore}/100
          </div>
          <div className="text-xs text-gray-400 font-mono tabular-nums">
            {summary.publishedArticlesCount} published · {summary.totalArticlesCount - summary.publishedArticlesCount}{' '}
            drafts
          </div>
        </div>
      </section>

      {/* Trend Chart + Reading Depth Split */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.4fr_1fr] gap-5 items-stretch">
        {/* Left: Views & Reading Time Trend */}
        <section
          aria-label="Views and reading time trend"
          className="rounded-2xl border border-white/[0.08] bg-[#130F28] flex flex-col justify-between overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-white">Traffic &amp; Reading Duration Trend</h3>
              {activeTrendPoint ? (
                <p className="text-xs text-gray-400 font-mono tabular-nums mt-0.5">
                  {activeTrendPoint.label} · {activeTrendPoint.views.toLocaleString('en-US')} views ·{' '}
                  {formatDuration(activeTrendPoint.avgReadSeconds)} avg read
                </p>
              ) : (
                <p className="text-xs text-gray-400 mt-0.5">Daily performance across your articles</p>
              )}
            </div>

            <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#0B0918] p-0.5">
              <button
                type="button"
                onClick={() => setChartMetric('views')}
                style={{
                  backgroundColor: chartMetric === 'views' ? '#6D28D9' : 'transparent',
                  color: chartMetric === 'views' ? '#FFFFFF' : '#9CA3AF',
                }}
                className="rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap cursor-pointer"
              >
                Views
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('readingTime')}
                style={{
                  backgroundColor: chartMetric === 'readingTime' ? '#6D28D9' : 'transparent',
                  color: chartMetric === 'readingTime' ? '#FFFFFF' : '#9CA3AF',
                }}
                className="rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap cursor-pointer"
              >
                Reading Time
              </button>
            </div>
          </div>

          <div className="p-4 flex-1 flex items-center justify-center">
            {trendPoints.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <BarChart3 size={22} className="mx-auto text-gray-500" />
                <p className="text-xs font-medium text-gray-300">No daily snapshots in this date range</p>
                <p className="text-xs text-gray-500">
                  Log a snapshot or load sample tracking data to plot daily views and reading time.
                </p>
              </div>
            ) : (
              <div className="w-full">
                <svg
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  className="w-full h-48 overflow-visible"
                  role="img"
                  aria-label="Article views and reading time trend chart"
                >
                  <defs>
                    <linearGradient id="blogDashboardAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>

                  {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = padY + usableH * (1 - ratio);
                    const tickVal = Math.round(maxChartValue * ratio);

                    return (
                      <g key={ratio}>
                        <line
                          x1={padX}
                          y1={y}
                          x2={chartWidth - padX}
                          y2={y}
                          stroke="rgba(255,255,255,0.07)"
                          strokeWidth="1"
                        />
                        <text
                          x={padX - 6}
                          y={y + 3}
                          textAnchor="end"
                          fill="#6B7280"
                          fontSize="10"
                          fontFamily="monospace"
                        >
                          {chartMetric === 'views' ? tickVal : `${Math.round(tickVal / 60)}m`}
                        </text>
                      </g>
                    );
                  })}

                  {areaPath && <path d={areaPath} fill="url(#blogDashboardAreaGrad)" />}
                  {linePath && (
                    <path d={linePath} fill="none" stroke="#A78BFA" strokeWidth="2.2" strokeLinejoin="round" />
                  )}

                  {svgCoords.map((coord, idx) => {
                    const isActive = activeTrendIdx === idx;

                    return (
                      <g key={coord.pt.date}>
                        {isActive && (
                          <line
                            x1={coord.x}
                            y1={padY}
                            x2={coord.x}
                            y2={padY + usableH}
                            stroke="rgba(167,139,250,0.35)"
                            strokeDasharray="3 3"
                          />
                        )}
                        <circle
                          cx={coord.x}
                          cy={coord.y}
                          r={isActive ? 4.5 : 3}
                          fill={isActive ? '#FFFFFF' : '#8B5CF6'}
                          stroke="#0B0918"
                          strokeWidth="1.5"
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredTrendIdx(idx)}
                          onFocus={() => setHoveredTrendIdx(idx)}
                          tabIndex={0}
                        >
                          <title>
                            {coord.pt.date}: {coord.pt.views} views, {formatDuration(coord.pt.avgReadSeconds)} avg read
                          </title>
                        </circle>
                      </g>
                    );
                  })}
                </svg>

                <div className="flex items-center justify-between px-6 text-[11px] font-mono tabular-nums text-gray-500">
                  <span>{trendPoints[0]?.label}</span>
                  {trendPoints.length > 2 && <span>{trendPoints[Math.floor(trendPoints.length / 2)]?.label}</span>}
                  <span>{trendPoints[trendPoints.length - 1]?.label}</span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Reading Time vs Estimated Read Depth */}
        <section
          aria-label="Reading time engagement breakdown"
          className="rounded-2xl border border-white/[0.08] bg-[#130F28] flex flex-col overflow-hidden"
        >
          <div className="border-b border-white/[0.08] px-5 py-3.5">
            <h3 className="text-sm font-semibold text-white">Reading Time vs. Estimated Length</h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Compares average session duration against estimated read time (220 wpm).
            </p>
          </div>

          <div className="divide-y divide-white/[0.08] flex-1">
            {engagementList.length === 0 ? (
              <div className="p-5 text-xs text-gray-400">No articles match the current filter.</div>
            ) : (
              engagementList.map((row) => (
                <div key={row.articleId} className="px-5 py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-white truncate max-w-[210px]">{row.title}</span>
                    <span className="font-mono tabular-nums text-gray-300 shrink-0">
                      {row.avgReadSeconds > 0 ? formatDuration(row.avgReadSeconds) : '0s'} /{' '}
                      {formatDuration(row.estReadSeconds)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className={`h-full transition-all duration-200 ${
                          row.completionPct >= 75
                            ? 'bg-emerald-500'
                            : row.completionPct >= 45
                              ? 'bg-amber-500'
                              : 'bg-purple-500'
                        }`}
                        style={{ width: `${row.completionPct}%` }}
                      />
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-gray-400 w-9 text-right">
                      {row.completionPct}%
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* High-Density Article Performance Table */}
      <section
        aria-label="Article performance table"
        className="rounded-2xl border border-white/[0.08] bg-[#130F28] overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-white">Article Performance</h3>
            <p className="text-xs text-gray-400">
              Views, reading completion, and SEO scores across saved drafts and published articles.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-gray-400">
            {filteredArticles.length} of {summary.totalArticlesCount} articles
          </span>
        </div>

        {filteredArticles.length === 0 ? (
          <div className="px-5 py-6 text-xs text-gray-400 flex items-center justify-between gap-3">
            <span>No articles match your current search or status filter.</span>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              style={{ backgroundColor: '#1A1630' }}
              className="rounded-lg border border-white/[0.1] px-3 py-1 text-xs text-purple-200 hover:border-purple-400/45 cursor-pointer"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-[11px] text-gray-400">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Article</th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('views')}
                      style={{ backgroundColor: 'transparent' }}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                    >
                      <span>Views</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Est. Read</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('avgReadSeconds')}
                      style={{ backgroundColor: 'transparent' }}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                    >
                      <span>Avg. Read</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('completionPct')}
                      style={{ backgroundColor: 'transparent' }}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                    >
                      <span>Completion</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('seoScore')}
                      style={{ backgroundColor: 'transparent' }}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                    >
                      <span>SEO</span>
                      <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="py-2.5 pl-3 pr-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.08]">
                {filteredArticles.map((row: DashboardArticleRow) => (
                  <tr key={row.articleId} className="hover:bg-white/[0.02]">
                    <td className="py-3 pl-5 pr-3 min-w-[220px]">
                      <div className="font-medium text-white truncate max-w-[300px]">{row.title}</div>
                      <div className="text-[11px] text-gray-400 mt-0.5 truncate max-w-[320px]">
                        <span className={row.status === 'Published' ? 'text-emerald-300' : 'text-gray-300'}>
                          {row.status}
                          {row.publishedTarget ? ` (${row.publishedTarget})` : ''}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>{row.category}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">{row.wordCount} words</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-white font-medium whitespace-nowrap">
                      {row.views.toLocaleString('en-US')}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-gray-400 whitespace-nowrap">
                      {row.estReadMinutes} min
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-gray-200 whitespace-nowrap">
                      {row.avgReadSeconds > 0 ? formatDuration(row.avgReadSeconds) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          row.completionPct >= 75
                            ? 'text-emerald-300'
                            : row.completionPct >= 45
                              ? 'text-amber-300'
                              : 'text-gray-400'
                        }
                      >
                        {row.completionPct > 0 ? `${row.completionPct}%` : '—'}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          row.seoGrade === 'Strong'
                            ? 'text-emerald-300'
                            : row.seoGrade === 'Fair'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                        }
                      >
                        {row.seoScore}/100
                      </span>
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenSnapshotForArticle(row.articleId)}
                          style={{ backgroundColor: '#1A1630' }}
                          className="rounded-md border border-white/[0.1] px-2 py-1 text-[11px] text-purple-200 hover:border-purple-400/45 cursor-pointer"
                        >
                          Log
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectDraftAndEdit(row.articleId)}
                          style={{ backgroundColor: '#1A1630' }}
                          className="rounded-md border border-white/[0.1] px-2 py-1 text-[11px] text-gray-200 hover:border-purple-400/45 cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Keyword Rankings Tracker */}
      <section
        aria-label="Keyword rankings tracker"
        className="rounded-2xl border border-white/[0.08] bg-[#130F28] overflow-hidden"
      >
        <div className="border-b border-white/[0.08] px-5 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Keyword Rankings Tracker</h3>
              <p className="text-xs text-gray-400">
                Track SERP rank positions, position changes, and live on-page keyword density across articles.
              </p>
            </div>

            <div
              role="group"
              aria-label="Filter keywords by rank tier"
              className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#0B0918] p-0.5"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'top3', label: 'Top 3' },
                  { id: 'top10', label: 'Top 10' },
                  { id: 'mid', label: '11–50' },
                  { id: 'unranked', label: 'Unranked' },
                ] as const
              ).map((tier) => (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setKeywordTier(tier.id)}
                  style={{
                    backgroundColor: keywordTier === tier.id ? '#6D28D9' : 'transparent',
                    color: keywordTier === tier.id ? '#FFFFFF' : '#9CA3AF',
                  }}
                  className="rounded-md px-2.5 py-1 text-[11px] font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {tier.label}
                </button>
              ))}
            </div>
          </div>

          {/* Add Keyword + Rank Form */}
          <form
            onSubmit={handleTrackKeywordSubmit}
            className="grid grid-cols-1 sm:grid-cols-[190px_1fr_120px_auto] gap-2"
          >
            <select
              aria-label="Select article for keyword rank"
              value={newKwArticleId}
              onChange={(e) => setNewKwArticleId(e.target.value)}
              className="rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 text-xs text-gray-100 focus:border-purple-500/60 focus:outline-none"
            >
              {drafts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title || 'Untitled Blog Article'}
                </option>
              ))}
            </select>

            <input
              type="text"
              aria-label="Keyword to track rank"
              value={newKwText}
              onChange={(e) => setNewKwText(e.target.value)}
              placeholder="Track keyword (e.g., react router cloudflare)..."
              className="rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
            />

            <input
              type="number"
              min={1}
              max={100}
              aria-label="Initial SERP rank position"
              value={newKwPosition}
              onChange={(e) => setNewKwPosition(e.target.value)}
              placeholder="Rank # (opt)"
              className="rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 font-mono text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
            />

            <button
              type="submit"
              style={{ backgroundColor: '#1A1630' }}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-purple-200 hover:border-purple-400/50 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus size={12} />
              <span>Track Rank</span>
            </button>
          </form>
        </div>

        {filteredKeywords.length === 0 ? (
          <div className="px-5 py-6 text-xs text-gray-400 space-y-1">
            <p className="text-gray-200 font-medium">No keyword rankings match the current view.</p>
            <p>Add a focus keyword above with its current Google SERP position, or clear active rank filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-[11px] text-gray-400">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Keyword</th>
                  <th className="py-2.5 px-3 font-medium">Article</th>
                  <th className="py-2.5 px-3 font-medium text-right">Rank</th>
                  <th className="py-2.5 px-3 font-medium text-right">Change</th>
                  <th className="py-2.5 px-3 font-medium">On-Page SEO</th>
                  <th className="py-2.5 px-3 font-medium text-right">Checked</th>
                  <th className="py-2.5 pl-3 pr-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.08]">
                {filteredKeywords.map((kwRow) => {
                  const rowKey = `${kwRow.articleId}:${kwRow.keyword.toLowerCase()}`;
                  const isEditing = editingKwKey === rowKey;

                  return (
                    <tr key={rowKey} className="hover:bg-white/[0.02]">
                      <td className="py-3 pl-5 pr-3 font-medium text-white">
                        <span className="truncate block max-w-[190px]">{kwRow.keyword}</span>
                      </td>
                      <td className="py-3 px-3 text-gray-300">
                        <span className="truncate block max-w-[180px]">{kwRow.articleTitle}</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="number"
                            min={1}
                            max={100}
                            aria-label={`Edit rank for ${kwRow.keyword}`}
                            value={editingKwRankValue}
                            onChange={(e) => setEditingKwRankValue(e.target.value)}
                            className="w-16 rounded border border-purple-400/50 bg-[#0B0918] px-2 py-0.5 text-right font-mono text-xs text-white focus:outline-none"
                          />
                        ) : kwRow.position !== null ? (
                          <span
                            className={
                              kwRow.position <= 3
                                ? 'text-emerald-300 font-semibold'
                                : kwRow.position <= 10
                                  ? 'text-purple-200 font-semibold'
                                  : 'text-gray-200'
                            }
                          >
                            #{kwRow.position}
                          </span>
                        ) : (
                          <span className="text-gray-500">Unranked</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {kwRow.rankDelta === null || kwRow.rankDelta === 0 ? (
                          <span className="inline-flex items-center gap-1 text-gray-500">
                            <Minus size={11} />
                            <span>0</span>
                          </span>
                        ) : kwRow.rankDelta > 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-emerald-300">
                            <ArrowUp size={11} />
                            <span>+{kwRow.rankDelta}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-rose-300">
                            <ArrowDown size={11} />
                            <span>{kwRow.rankDelta}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-gray-400 whitespace-nowrap">
                        <span className="font-mono tabular-nums text-gray-200">{kwRow.densityPct.toFixed(2)}%</span>
                        <span aria-hidden="true"> · </span>
                        <span>{kwRow.placements.length > 0 ? kwRow.placements.join(' · ') : 'Body only'}</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-gray-400 whitespace-nowrap">
                        {kwRow.lastChecked}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Save rank for ${kwRow.keyword}`}
                              onClick={() => handleSaveInlineRank(kwRow)}
                              style={{ backgroundColor: '#1A1630' }}
                              className="rounded border border-emerald-500/40 p-1 text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                            >
                              <Check size={12} />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel rank edit"
                              onClick={() => {
                                setEditingKwKey(null);
                                setEditingKwRankValue('');
                              }}
                              style={{ backgroundColor: '#1A1630' }}
                              className="rounded border border-white/[0.1] p-1 text-gray-400 hover:text-white cursor-pointer"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Update rank for ${kwRow.keyword}`}
                              onClick={() => {
                                setEditingKwKey(rowKey);
                                setEditingKwRankValue(kwRow.position !== null ? String(kwRow.position) : '');
                              }}
                              style={{ backgroundColor: '#1A1630' }}
                              className="inline-flex items-center gap-1 rounded border border-white/[0.1] px-2 py-0.5 text-[11px] text-gray-200 hover:border-purple-400/45 cursor-pointer"
                            >
                              <Edit3 size={10} />
                              <span>Rank</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove tracked keyword ${kwRow.keyword}`}
                              onClick={() => handleRemoveTrackedKeyword(kwRow)}
                              style={{ backgroundColor: 'transparent' }}
                              className="rounded p-1 text-gray-500 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
