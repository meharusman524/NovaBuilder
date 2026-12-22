import { Check, Copy, FileCode2, LayoutTemplate, Monitor, Rocket, Smartphone, Sparkles } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  BLOG_TEMPLATE_CATEGORIES,
  BLOGGER_LAYOUT_PRESETS,
  BLOGGER_POST_TEMPLATES,
  compileBloggerLayoutPreviewDocument,
  getBloggerLayoutPresetById,
  type ApplyTemplateOptions,
  type BlogPostTemplate,
  type BlogTemplateCategory,
} from '~/lib/blog/blogPostTemplates';
import type { BlogArticleDraft, BloggerLayoutId } from '~/types/blog';

export interface BlogTemplatesAndLayoutsTabProps {
  activeDraft: BlogArticleDraft;
  copiedFormat: 'md' | 'html' | 'blogger-html' | null;
  onApplyTemplate: (template: BlogPostTemplate, options: ApplyTemplateOptions) => void;
  onSelectBloggerLayout: (layoutId: BloggerLayoutId) => void;
  onCopyBloggerHtml: () => void;
  onOpenExternalPublish: () => void;
}

function LayoutThumbnailSchematic({ layoutId, accentHex }: { layoutId: BloggerLayoutId; accentHex: string }) {
  if (layoutId === 'editorial-magazine') {
    return (
      <div className="w-16 h-12 shrink-0 rounded-md border border-white/[0.12] bg-[#0B0918] p-1.5 flex flex-col gap-1">
        <div className="h-1.5 w-full rounded-sm bg-slate-500/50" />
        <div className="h-3.5 w-full rounded-sm bg-slate-600/40 border border-white/[0.08]" />
        <div className="h-1.5 w-10 rounded-sm bg-slate-500/40" />
        <div className="h-1.5 w-full rounded-sm" style={{ backgroundColor: `${accentHex}55` }} />
      </div>
    );
  }

  if (layoutId === 'tutorial-guide') {
    return (
      <div className="w-16 h-12 shrink-0 rounded-md border border-white/[0.12] bg-[#0B0918] p-1.5 flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <div className="h-1.5 w-3 rounded-sm" style={{ backgroundColor: accentHex }} />
          <div className="h-1.5 flex-1 rounded-sm bg-slate-500/50" />
        </div>
        <div className="flex items-center gap-1">
          <div className="h-1.5 w-3 rounded-sm" style={{ backgroundColor: accentHex }} />
          <div className="h-1.5 flex-1 rounded-sm bg-slate-500/50" />
        </div>
        <div className="h-3 w-full rounded-sm border border-teal-400/35 bg-teal-500/10" />
      </div>
    );
  }

  if (layoutId === 'product-review') {
    return (
      <div className="w-16 h-12 shrink-0 rounded-md border border-white/[0.12] bg-[#0B0918] p-1.5 flex flex-col gap-1">
        <div className="h-3.5 w-full rounded-sm border border-amber-400/45 bg-amber-500/15" />
        <div className="h-1.5 w-11 rounded-sm bg-slate-500/50" />
        <div className="h-1.5 w-full rounded-sm bg-slate-600/40" />
        <div className="h-1.5 w-8 rounded-sm bg-slate-600/40" />
      </div>
    );
  }

  if (layoutId === 'comparison-brief') {
    return (
      <div className="w-16 h-12 shrink-0 rounded-md border border-white/[0.12] bg-[#0B0918] p-1.5 flex flex-col gap-1">
        <div className="h-2.5 w-full rounded-sm border border-purple-400/45 bg-purple-500/15" />
        <div className="grid grid-cols-2 gap-1 flex-1">
          <div className="rounded-sm border border-white/[0.1] bg-slate-700/30" />
          <div className="rounded-sm border border-white/[0.1] bg-slate-700/30" />
        </div>
      </div>
    );
  }

  if (layoutId === 'newsletter-digest') {
    return (
      <div className="w-16 h-12 shrink-0 rounded-md border border-white/[0.12] bg-[#0B0918] p-1.5 flex flex-col gap-1">
        <div className="h-2 w-full rounded-sm" style={{ backgroundColor: `${accentHex}55` }} />
        <div className="h-2.5 w-full rounded-sm border border-white/[0.1] bg-slate-700/30" />
        <div className="h-2.5 w-full rounded-sm border border-white/[0.1] bg-slate-700/30" />
      </div>
    );
  }

  return (
    <div className="w-16 h-12 shrink-0 rounded-md border border-white/[0.12] bg-[#0B0918] p-1.5 flex flex-col gap-1">
      <div className="h-3 w-full rounded-sm bg-slate-600/45" />
      <div className="h-1.5 w-10 rounded-sm bg-slate-500/50" />
      <div className="h-1.5 w-full rounded-sm bg-slate-600/40" />
      <div className="h-1.5 w-9 rounded-sm bg-slate-600/40" />
    </div>
  );
}

export function BlogTemplatesAndLayoutsTab({
  activeDraft,
  copiedFormat,
  onApplyTemplate,
  onSelectBloggerLayout,
  onCopyBloggerHtml,
  onOpenExternalPublish,
}: BlogTemplatesAndLayoutsTabProps) {
  const [selectedCategory, setSelectedCategory] = useState<'All' | BlogTemplateCategory>('All');
  const [keepTopic, setKeepTopic] = useState<boolean>(() => Boolean(activeDraft.topic.trim()));
  const [applyRecommendedLayout, setApplyRecommendedLayout] = useState<boolean>(true);
  const [previewIncludeCover, setPreviewIncludeCover] = useState<boolean>(true);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');

  const activeLayoutId: BloggerLayoutId = activeDraft.bloggerLayout || 'standard';
  const activeLayoutPreset = useMemo(() => getBloggerLayoutPresetById(activeLayoutId), [activeLayoutId]);

  const filteredTemplates = useMemo(() => {
    if (selectedCategory === 'All') {
      return BLOGGER_POST_TEMPLATES;
    }

    return BLOGGER_POST_TEMPLATES.filter((tpl) => tpl.categoryLabel === selectedCategory);
  }, [selectedCategory]);

  const previewHtmlDocument = useMemo(() => {
    return compileBloggerLayoutPreviewDocument(activeDraft, activeLayoutId, previewIncludeCover);
  }, [activeDraft, activeLayoutId, previewIncludeCover]);

  return (
    <div className="flex-1 overflow-y-auto modern-scrollbar p-5 space-y-6">
      {/* Section 1: Built-In Professional Blog Post Templates */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#130F28] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <LayoutTemplate size={16} className="text-purple-300 shrink-0" />
              <h3 className="text-sm font-semibold text-white">Professional Blog Post Templates</h3>
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Start from structured editorial blueprints with SEO headings, Key Takeaways, and FAQ sections—fully
              editable with Undo support.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-gray-300">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={keepTopic}
                onChange={(e) => setKeepTopic(e.target.checked)}
                disabled={!activeDraft.topic.trim()}
                className="rounded border-white/20 bg-[#0B0918] text-purple-600 focus:ring-purple-500 disabled:opacity-40"
              />
              <span className={!activeDraft.topic.trim() ? 'text-gray-500' : ''}>
                Keep my current topic{activeDraft.topic.trim() ? ` ("${activeDraft.topic.trim().slice(0, 28)}")` : ''}
              </span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={applyRecommendedLayout}
                onChange={(e) => setApplyRecommendedLayout(e.target.checked)}
                className="rounded border-white/20 bg-[#0B0918] text-purple-600 focus:ring-purple-500"
              />
              <span>Apply recommended Blogger layout</span>
            </label>
          </div>
        </div>

        {/* Category Filters */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.08] pb-3">
          {BLOG_TEMPLATE_CATEGORIES.map((category) => {
            const isSelected = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                style={{
                  backgroundColor: isSelected ? '#6D28D9' : '#1A1630',
                  color: isSelected ? '#FFFFFF' : '#D1D5DB',
                }}
                className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs font-medium hover:border-purple-400/50 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                {category}
              </button>
            );
          })}
        </div>

        {/* Templates Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
          {filteredTemplates.map((template) => {
            const isApplied = activeDraft.templateId === template.id;
            const recLayout = getBloggerLayoutPresetById(template.recommendedLayout);

            return (
              <article
                key={template.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition ${
                  isApplied
                    ? 'border-purple-400/60 bg-[#1B1538]'
                    : 'border-white/[0.08] bg-[#0B0918]/80 hover:border-purple-400/35'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold text-white">{template.name}</h4>
                      <p className="text-[11px] text-purple-300 mt-0.5 font-mono tabular-nums">
                        {template.categoryLabel} · {template.estimatedReadTime} · {template.sections.length} sections ·{' '}
                        {recLayout.name}
                      </p>
                    </div>
                    {isApplied && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 whitespace-nowrap shrink-0">
                        <Check size={12} />
                        <span>Active</span>
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-gray-300 leading-relaxed">{template.description}</p>

                  <div className="rounded-lg border border-white/[0.06] bg-[#130F28]/80 px-3 py-2 space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">
                      Included Sections
                    </div>
                    <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-gray-300">
                      {template.sections.map((sec, idx) => (
                        <li key={`${template.id}-sec-${idx}`} className="truncate">
                          <span className="font-mono text-purple-300/90 mr-1">{idx + 1}.</span>
                          {sec.heading}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                  <span className="text-[11px] text-gray-400 truncate">Best for: {template.bestFor}</span>
                  <button
                    type="button"
                    onClick={() => onApplyTemplate(template, { keepTopic, applyRecommendedLayout })}
                    style={{ background: 'linear-gradient(90deg, #6D28D9 0%, #7C3AED 100%)' }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles size={12} />
                    <span>Use Template</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Section 2: Pre-Designed Blogger Post Layouts + Live HTML Preview */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#130F28] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileCode2 size={16} className="text-purple-300 shrink-0" />
              <h3 className="text-sm font-semibold text-white">Pre-Designed Blogger Post Layouts</h3>
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Engineered with Blogger-safe inline styling so callout boxes, numbered tutorial steps, and verdicts stay
              crisp on any Blogspot theme.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 text-xs text-gray-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={previewIncludeCover}
                onChange={(e) => setPreviewIncludeCover(e.target.checked)}
                className="rounded border-white/20 bg-[#0B0918] text-purple-600 focus:ring-purple-500"
              />
              <span>Include Cover Image</span>
            </label>

            <button
              type="button"
              onClick={onCopyBloggerHtml}
              style={{ backgroundColor: '#1A1630' }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-gray-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedFormat === 'blogger-html' ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              <span>Copy Blogger HTML</span>
            </button>

            <button
              type="button"
              onClick={onOpenExternalPublish}
              style={{ backgroundColor: '#6D28D9' }}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Rocket size={13} />
              <span>Export / Upload to Blogger</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[360px_1fr] gap-4">
          {/* Layout Preset Picker */}
          <div className="space-y-2.5" role="radiogroup" aria-label="Blogger pre-designed layouts">
            {BLOGGER_LAYOUT_PRESETS.map((preset) => {
              const selected = activeLayoutId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onSelectBloggerLayout(preset.id)}
                  style={{
                    backgroundColor: selected ? '#1D173C' : '#0B0918',
                  }}
                  className={`w-full text-left rounded-xl border p-3 flex items-start gap-3 transition cursor-pointer ${
                    selected ? 'border-purple-400/70' : 'border-white/[0.08] hover:border-purple-400/40'
                  }`}
                >
                  <LayoutThumbnailSchematic layoutId={preset.id} accentHex={preset.accentHex} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">{preset.name}</span>
                      {selected && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300 shrink-0">
                          <Check size={11} />
                          <span>Selected</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-400 leading-snug">{preset.tagline}</p>
                    <p className="text-[10px] text-purple-300/90 truncate">{preset.highlights.join(' · ')}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Live Isolated Blogger HTML Preview */}
          <div className="rounded-xl border border-white/[0.1] bg-[#0B0918] flex flex-col overflow-hidden min-h-[420px]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#100D22] px-3.5 py-2 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-white">Live Blogger Preview: {activeLayoutPreset.name}</span>
                <span className="text-gray-400 ml-2 text-[11px]">
                  Applied to Copy HTML, Blogger .xml, and direct Blogger API upload
                </span>
              </div>
              <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#0B0918] p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewViewport('desktop')}
                  style={{
                    backgroundColor: previewViewport === 'desktop' ? '#6D28D9' : 'transparent',
                    color: previewViewport === 'desktop' ? '#FFFFFF' : '#9CA3AF',
                  }}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer"
                >
                  <Monitor size={11} />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('mobile')}
                  style={{
                    backgroundColor: previewViewport === 'mobile' ? '#6D28D9' : 'transparent',
                    color: previewViewport === 'mobile' ? '#FFFFFF' : '#9CA3AF',
                  }}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer"
                >
                  <Smartphone size={11} />
                  <span>Mobile</span>
                </button>
              </div>
            </div>

            <div className="flex-1 bg-[#141126] p-4 flex justify-center overflow-auto">
              <div
                className={`bg-white rounded-xl border border-white/10 shadow-2xl overflow-hidden transition-all duration-200 ${
                  previewViewport === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'
                }`}
              >
                <iframe
                  title="Blogger post layout preview"
                  sandbox=""
                  srcDoc={previewHtmlDocument}
                  className="w-full h-[460px] border-0 bg-white block"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default BlogTemplatesAndLayoutsTab;
