import { AlertTriangle, CheckCircle2, Plus, SearchCheck, TrendingUp, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { BlogSeoAnalysis, KeywordDensityStatus, SeoCheckStatus } from '~/lib/blog/blogSeoAnalyzer';

interface SeoAnalyzerPanelProps {
  analysis: BlogSeoAnalysis;
  onAddKeyword: (keyword: string) => void;
  onRemoveKeyword: (keyword: string) => void;
  onJumpToEditor: () => void;
}

function renderCheckIcon(status: SeoCheckStatus) {
  if (status === 'pass') {
    return <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />;
  }

  if (status === 'warn') {
    return <AlertTriangle size={15} className="text-amber-400 shrink-0" />;
  }

  return <XCircle size={15} className="text-rose-400 shrink-0" />;
}

function getDensityLabel(status: KeywordDensityStatus): { text: string; className: string } {
  if (status === 'optimal') {
    return { text: 'Optimal (0.5–2.5%)', className: 'text-emerald-300' };
  }

  if (status === 'low') {
    return { text: 'Low (<0.5%)', className: 'text-amber-300' };
  }

  if (status === 'high') {
    return { text: 'High (>2.5%)', className: 'text-rose-300' };
  }

  return { text: 'Not found (0%)', className: 'text-rose-300' };
}

export function SeoAnalyzerPanel({ analysis, onAddKeyword, onRemoveKeyword, onJumpToEditor }: SeoAnalyzerPanelProps) {
  const [newKeyword, setNewKeyword] = useState('');

  const scorePct = Math.min(100, Math.max(0, Math.round((analysis.score / Math.max(1, analysis.maxScore)) * 100)));

  const scoreToneClass =
    analysis.grade === 'Strong' ? 'text-emerald-300' : analysis.grade === 'Fair' ? 'text-amber-300' : 'text-rose-300';

  const barColorClass =
    analysis.grade === 'Strong' ? 'bg-emerald-500' : analysis.grade === 'Fair' ? 'bg-amber-500' : 'bg-rose-500';

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const clean = newKeyword.trim();

    if (!clean) {
      return;
    }

    onAddKeyword(clean);
    setNewKeyword('');
  };

  return (
    <div className="flex-1 overflow-y-auto modern-scrollbar p-5 space-y-6">
      {/* Top Score Overview Strip */}
      <section
        aria-label="SEO score summary"
        className="rounded-2xl border border-white/[0.08] bg-[#130F28] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex flex-col">
              <span className="text-[11px] font-medium uppercase tracking-wider text-gray-400">Overall SEO Score</span>
              <div className="flex items-baseline gap-2.5 mt-0.5">
                <span className={`font-mono text-3xl font-bold tabular-nums ${scoreToneClass}`}>
                  {analysis.score}/{analysis.maxScore}
                </span>
                <span className={`text-sm font-semibold ${scoreToneClass}`}>{analysis.grade}</span>
              </div>
            </div>

            <div className="hidden sm:block h-10 w-px bg-white/[0.08]" aria-hidden="true" />

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-300 font-mono tabular-nums">
              <span className="text-emerald-300">{analysis.passedCount} passed</span>
              <span className="text-gray-600" aria-hidden="true">
                ·
              </span>
              <span className="text-amber-300">{analysis.warningCount} needs work</span>
              <span className="text-gray-600" aria-hidden="true">
                ·
              </span>
              <span className="text-rose-300">{analysis.failedCount} missing</span>
              <span className="text-gray-600" aria-hidden="true">
                ·
              </span>
              <span>{analysis.totalWords} total words</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onJumpToEditor}
            style={{ backgroundColor: '#1A1630' }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-gray-200 hover:border-purple-400/50 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SearchCheck size={14} className="text-purple-300" />
            <span>Edit Article to Improve Score</span>
          </button>
        </div>

        <div
          className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]"
          role="progressbar"
          aria-valuenow={scorePct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className={`h-full transition-all duration-200 ${barColorClass}`} style={{ width: `${scorePct}%` }} />
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        {/* Left: Weighted SEO Audit Checklist */}
        <section
          aria-label="SEO audit checklist"
          className="rounded-2xl border border-white/[0.08] bg-[#130F28] overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-white">SEO Audit Checklist</h3>
              <p className="text-xs text-gray-400">
                Live scoring across metadata, URL slug, structure, and focus keyword.
              </p>
            </div>
          </div>

          <ul className="divide-y divide-white/[0.08]">
            {analysis.checks.map((check) => {
              const statusLabel = check.status === 'pass' ? 'Pass' : check.status === 'warn' ? 'Needs work' : 'Missing';

              return (
                <li key={check.id} className="px-5 py-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      {renderCheckIcon(check.status)}
                      <span className="text-xs sm:text-sm font-medium text-white truncate">{check.label}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs shrink-0">
                      <span
                        className={
                          check.status === 'pass'
                            ? 'text-emerald-300'
                            : check.status === 'warn'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                        }
                      >
                        {statusLabel}
                      </span>
                      <span className="text-gray-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-gray-300">
                        {check.score}/{check.maxScore} pts
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-gray-400 leading-relaxed pl-6">{check.detail}</p>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Right: Keyword Density Analyzer & Top Detected Terms */}
        <section
          aria-label="Keyword density analyzer"
          className="rounded-2xl border border-white/[0.08] bg-[#130F28] overflow-hidden"
        >
          <div className="border-b border-white/[0.08] px-5 py-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">Keyword Density Analyzer</h3>
                <p className="text-xs text-gray-400">
                  Target density is <span className="font-mono text-gray-200">0.5%–2.5%</span> per keyword to rank
                  without over-stuffing.
                </p>
              </div>
            </div>

            <form onSubmit={handleTrackSubmit} className="flex gap-2">
              <input
                type="text"
                aria-label="Track new focus keyword"
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                placeholder="Track a focus keyword (e.g., local-first ai)..."
                className="flex-1 min-w-0 rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
              />
              <button
                type="submit"
                style={{ backgroundColor: '#1A1630' }}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-purple-200 hover:border-purple-400/50 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus size={12} />
                <span>Track</span>
              </button>
            </form>
          </div>

          {analysis.keywordStats.length === 0 ? (
            <div className="px-5 py-6 text-xs text-gray-400 space-y-1">
              <p className="text-gray-200 font-medium">No focus keywords tracked yet.</p>
              <p>Type a keyword above or click + Track on any frequent term detected below.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[11px] text-gray-400">
                    <th className="py-2.5 pl-5 pr-2 font-medium">Focus Keyword</th>
                    <th className="py-2.5 px-2 font-medium text-right">Count</th>
                    <th className="py-2.5 px-2 font-medium text-right">Density</th>
                    <th className="py-2.5 px-2 font-medium">Placements</th>
                    <th className="py-2.5 pl-2 pr-5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.08]">
                  {analysis.keywordStats.map((item) => {
                    const densityMeta = getDensityLabel(item.status);

                    const placements = [
                      item.inTitle ? 'Title' : null,
                      item.inSlug ? 'Slug' : null,
                      item.inMetaDescription ? 'Meta' : null,
                      item.inHeadings ? 'H2' : null,
                    ].filter(Boolean);

                    return (
                      <tr key={item.keyword} className="hover:bg-white/[0.02]">
                        <td className="py-3 pl-5 pr-2 font-medium text-white">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate max-w-[140px]">{item.keyword}</span>
                            <button
                              type="button"
                              aria-label={`Remove tracked keyword ${item.keyword}`}
                              onClick={() => onRemoveKeyword(item.keyword)}
                              style={{ backgroundColor: 'transparent' }}
                              className="text-gray-500 hover:text-rose-300 cursor-pointer shrink-0"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums text-gray-200">
                          {item.occurrences}×
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums text-gray-200">
                          {item.densityPct.toFixed(2)}%
                        </td>
                        <td className="py-3 px-2 text-[11px] text-gray-400">
                          {placements.length > 0 ? placements.join(' · ') : 'Body only'}
                        </td>
                        <td
                          className={`py-3 pl-2 pr-5 text-right font-medium whitespace-nowrap ${densityMeta.className}`}
                        >
                          {densityMeta.text}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Auto-detected Frequent Terms */}
          <div className="border-t border-white/[0.08] px-5 py-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <TrendingUp size={14} className="text-purple-300" />
              <span>Top Frequent Terms Detected in Draft</span>
            </div>

            {analysis.topTerms.length === 0 ? (
              <p className="text-xs text-gray-400">
                Write or generate at least a few sentences to analyze recurring words and 2-word phrases.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {analysis.topTerms.map((termItem) => {
                  const alreadyTracked = analysis.keywordStats.some(
                    (k) => k.keyword.toLowerCase() === termItem.term.toLowerCase(),
                  );

                  return (
                    <div key={termItem.term} className="py-2 flex items-center justify-between gap-3 text-xs">
                      <span className="text-gray-200 font-medium truncate">{termItem.term}</span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono tabular-nums text-gray-400">
                          {termItem.count}× · {termItem.densityPct.toFixed(2)}%
                        </span>
                        {!alreadyTracked ? (
                          <button
                            type="button"
                            onClick={() => onAddKeyword(termItem.term)}
                            style={{ backgroundColor: '#1A1630' }}
                            className="rounded-md border border-white/[0.1] px-2 py-0.5 text-[11px] text-purple-200 hover:border-purple-400/50 whitespace-nowrap cursor-pointer"
                          >
                            + Track
                          </button>
                        ) : (
                          <span className="text-[11px] text-emerald-300">Tracked</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
