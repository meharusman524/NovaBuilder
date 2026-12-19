import { BookOpenText, Globe, Image as ImageIcon, Search } from 'lucide-react';
import React from 'react';
import { slugifyTitle } from '~/lib/blog/blogDraftStore';
import type { BlogArticleDraft } from '~/types/blog';

export interface BlogSeoPreviewTabProps {
  activeDraft: BlogArticleDraft;
  isRtl: boolean;
  resolvedCoverUrl: string;
  coverImageError: boolean;
  hasInvalidNonEmptyCover: boolean;
  onCoverImageError: () => void;
}

export function BlogSeoPreviewTab({
  activeDraft,
  isRtl,
  resolvedCoverUrl,
  coverImageError,
  hasInvalidNonEmptyCover,
  onCoverImageError,
}: BlogSeoPreviewTabProps) {
  return (
    <div className="flex-1 overflow-y-auto modern-scrollbar p-5 space-y-6">
      <section className="rounded-2xl border border-white/[0.08] bg-[#130F28] p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-purple-300">
          <Search size={14} />
          <span>Live Google Search Result Preview</span>
        </div>

        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className={`rounded-xl border border-white/[0.08] bg-[#0B0918] p-5 max-w-2xl space-y-1.5 ${
            isRtl ? 'text-right' : ''
          }`}
        >
          <div className="flex items-center gap-2 text-xs text-gray-300">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1A1630] border border-white/10 shrink-0">
              <Globe size={12} className="text-purple-300" />
            </span>
            <div>
              <div className="text-xs font-medium text-gray-200">{activeDraft.author || 'NovaBuilder Editorial'}</div>
              <div className="text-[11px] text-gray-400 font-mono">
                https://yourblog.com/blog/{slugifyTitle(activeDraft.slug || activeDraft.title)}
              </div>
            </div>
          </div>

          <h3 className="text-lg font-medium text-[#8AB4F8] leading-snug pt-1">
            {(activeDraft.metaTitle || activeDraft.title || 'Untitled Blog Article').slice(0, 65)}
          </h3>
          <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
            {(
              activeDraft.metaDescription ||
              activeDraft.excerpt ||
              'Add a meta description in the Article Editor to preview your Google search snippet.'
            ).slice(0, 165)}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-[#130F28] p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-purple-300">
          <BookOpenText size={14} />
          <span>OpenGraph Social Share Preview</span>
        </div>

        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className={`max-w-xl overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0B0918] shadow-xl ${
            isRtl ? 'text-right' : ''
          }`}
        >
          <div className="relative aspect-[1200/630] w-full bg-[#17132D] overflow-hidden">
            {!coverImageError && !hasInvalidNonEmptyCover && resolvedCoverUrl ? (
              <img
                src={resolvedCoverUrl}
                alt={activeDraft.title || 'Social share cover'}
                referrerPolicy="no-referrer"
                onError={onCoverImageError}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#23194B] to-[#120E28] p-6 text-center">
                <ImageIcon size={24} className="text-purple-300" />
                <span className="text-sm font-semibold text-white">{activeDraft.title || 'Article Cover'}</span>
              </div>
            )}
          </div>
          <div className="p-4 space-y-1.5 border-t border-white/[0.08]">
            <div className="text-[11px] uppercase tracking-wider text-purple-300 font-medium">
              {activeDraft.category || 'Guides'} · {activeDraft.author || 'NovaBuilder Editorial'} ·{' '}
              {activeDraft.language}
            </div>
            <h4 className="text-base font-semibold text-white">{activeDraft.title || 'Untitled Blog Article'}</h4>
            <p className="text-xs text-gray-300 line-clamp-2">
              {activeDraft.excerpt || activeDraft.metaDescription || 'Article summary preview.'}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

export default BlogSeoPreviewTab;
